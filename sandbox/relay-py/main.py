#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""小小沙盒 · Python 中继（WorkBuddy 发布用）

和 Node 版（sandbox/relay/server.js）、CF Worker 版（relay-worker/）协议完全一致：
  连接   ws(s)://<host>/room/<4~12 位大写字母数字房间码>
  消息   JSON 文本帧
    hi   {name,host,key,skin,skinMode,skinData,seed,model}  握手（model=steve/alex）
    w    {id,host,room,players,hostName,edits}        欢迎包（回给本人）
    j    {id,name}                                    有人加入（广播给其他人）
    blk  {x,y,z,id}                                   方块改动（广播 + 记录）
    ping {n} -> pong {n}
    st/mb/hit/hurt/chat/...                           原样转发，带上 from
    l    {id,name}                                    离开
    host {id}                                         换房主
    err  {code,msg}                                   badkey / hosted / rate
    bye  {reason}                                     房间关闭
鉴权：玩家带 fe_token -> auth/v1/user 验身份 -> 用本人 JWT 读 users.role/status；
      status=banned 拒绝联机，role=admin（或 status=管理员）才能改官方共享世界种子。
用法：PORT=8080 python main.py
"""
import asyncio
import base64
import json
import os
import re
import struct
import time
from urllib.parse import quote

from aiohttp import web, WSMsgType
import aiohttp

# supabase 鉴权：玩家 hi 包带 fe_token，向 supabase 验证身份，昵称以服务端为准，防冒名
SUPABASE_URL = os.environ.get("SUPABASE_URL", "https://yowwyasttkywyqgseuqz.supabase.co")
SUPABASE_ANON = os.environ.get("SUPABASE_ANON", "sb_publishable_j4rpi2ejPTMGxo79uaaX3g_kQYrinS4")
# 管理员白名单：逗号分隔的 supabase user id / 邮箱。留空 = 没人能改官方共享世界的种子。
管理员UID = {x.strip() for x in os.environ.get("ADMIN_UIDS", "").split(",") if x.strip()}
管理员邮箱 = {x.strip().lower() for x in os.environ.get("ADMIN_EMAILS", "").split(",") if x.strip()}

配置 = {
    "每房人数上限": 12,
    "房间数上限": 200,
    "单房方块改动上限": 40000,
    "房主断线宽限毫秒": 20000,     # 房主掉线留 20 秒，可用密钥认回
    "空房保留毫秒": 60000,         # 空房留 1 分钟
    "单连接消息上限每分钟": 1800,
    "单条消息字节上限": 64 * 1024,
    "永久房间码": "SHARE1",        # 官方共享世界：常驻、对外公开、改动落盘
    # 相对路径会跟着启动目录变，发布环境里很容易写进临时盘，重启就没了。
    # 默认用脚本所在目录的绝对路径，支持环境变量覆盖；写不进去再退到用户目录。
    "永久世界存档": os.environ.get("SHARE_WORLD_FILE") or os.path.join(
        os.path.dirname(os.path.abspath(__file__)), "share_world.json"),
    "落盘间隔秒": 1,
    # 永久世界背包：按 supabase 账号 uid 存，跟昵称/设备无关
    "共享背包存档": os.environ.get("SHARE_BAGS_FILE") or os.path.join(
        os.path.dirname(os.path.abspath(__file__)), "share_bags.json"),
}
永久世界默认种子 = "town"

# ---------- MC Java 服务器转接层 ----------
# 浏览器不能开裸 TCP，只能 WebSocket。转接层做纯字节搬运：浏览器 WS ↔ Java 服 TCP。
# MC 协议包（握手/登录/区块/实体…）由浏览器端自己编解码，中继只转字节，不碰内容。
# 白名单防止中继被当成任意 TCP 代理（SSRF 打内网）。默认放行用户那台 Paper 26.3。
MC_ALLOW_HOSTS = {x.strip().lower() for x in os.environ.get(
    "MC_ALLOW_HOSTS", "jint.mcsh.gg,15.204.85.131").split(",") if x.strip()}
MC_ALLOW_PORTS = {int(x.strip()) for x in os.environ.get(
    "MC_ALLOW_PORTS", "25565,10335").split(",") if x.strip().isdigit()}
MC_MAX_SESSION_BYTES = 32 * 1024 * 1024   # 单会话上下行各 32MB 上限，防跑飞
MC_CONNECT_TIMEOUT = 12                    # 连 Java 服超时秒
MC_SESSION = {}                            # session key -> 会话状态（计数/限流）

房间码规则 = re.compile(r"^[A-Z0-9]{4,12}$")
房间表 = {}          # 房间码 -> 房间
共享背包 = {}        # supabase uid -> 背包数据，永久世界按账号存
落盘脏 = False       # 永久世界有新改动时置 True，由周期任务写盘
背包脏 = False       # 共享背包有改动时置 True
START = time.time()


def 标记落盘(房间=None):
    global 落盘脏
    落盘脏 = True


def 标记背包落盘():
    global 背包脏
    背包脏 = True


def 存档路径():
    """优先配置路径，写不了就退到用户目录，至少别因为只读盘丢档"""
    p = 配置["永久世界存档"]
    d = os.path.dirname(os.path.abspath(p)) or "."
    try:
        os.makedirs(d, exist_ok=True)
        if os.access(d, os.W_OK):
            return p
    except Exception:
        pass
    兜底 = os.path.join(os.path.expanduser("~"), ".workbuddy_share_world.json")
    try:
        os.makedirs(os.path.dirname(兜底), exist_ok=True)
    except Exception:
        pass
    return 兜底


def 存永久世界():
    """把永久世界的种子和方块改动写到磁盘，重启不丢；同目录临时文件 + 原子替换"""
    global 落盘脏
    房间 = 房间表.get(配置["永久房间码"])
    if 房间 is None:
        return
    数据 = {"seed": 房间.get("seed") or "", "edits": 房间.get("edits") or {}}
    p = 存档路径()
    tmp = p + ".tmp"
    try:
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(数据, f, ensure_ascii=False)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, p)
        # 留一份上一版，写坏了或误清空还能救回来
        try:
            with open(p + ".bak", "w", encoding="utf-8") as b:
                json.dump(数据, b, ensure_ascii=False)
        except Exception:
            pass
        落盘脏 = False
    except Exception as e:
        print("[落盘失败]", p, e)


def 背包存档路径():
    """和永久世界一样：优先脚本目录，写不了退用户目录"""
    p = 配置["共享背包存档"]
    d = os.path.dirname(os.path.abspath(p)) or "."
    try:
        os.makedirs(d, exist_ok=True)
        if os.access(d, os.W_OK):
            return p
    except Exception:
        pass
    兜底 = os.path.join(os.path.expanduser("~"), ".workbuddy_share_bags.json")
    try:
        os.makedirs(os.path.dirname(兜底), exist_ok=True)
    except Exception:
        pass
    return 兜底


def 存共享背包():
    """按账号落盘背包；同目录临时文件 + fsync + 原子替换，留 .bak"""
    global 背包脏
    p = 背包存档路径()
    tmp = p + ".tmp"
    try:
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(共享背包, f, ensure_ascii=False)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, p)
        try:
            with open(p + ".bak", "w", encoding="utf-8") as b:
                json.dump(共享背包, b, ensure_ascii=False)
        except Exception:
            pass
        背包脏 = False
    except Exception as e:
        print("[背包落盘失败]", p, e)


def 载共享背包():
    for p in [配置["共享背包存档"], 配置["共享背包存档"] + ".bak", 背包存档路径()]:
        try:
            with open(p, "r", encoding="utf-8") as f:
                数据 = json.load(f)
            if not isinstance(数据, dict):
                continue
            共享背包.clear()
            for k, v in 数据.items():
                if isinstance(k, str) and isinstance(v, dict):
                    共享背包[k] = v
            print("[共享背包] 已载入 %d 个账号" % len(共享背包))
            return
        except FileNotFoundError:
            continue
        except Exception as e:
            print("[共享背包载入失败]", p, e)


def 规范背包(数据):
    """只收白名单字段，限长限量，别让坏包撑爆存档"""
    if not isinstance(数据, dict):
        return None
    inv = 数据.get("inv")
    if not isinstance(inv, list) or len(inv) > 64:
        return None
    干净 = {"inv": []}
    for it in inv:
        if it == 0 or it is None:
            干净["inv"].append(0)
        elif isinstance(it, list) and len(it) == 2:
            iid, n = it
            if not isinstance(iid, int) or not isinstance(n, int):
                return None
            干净["inv"].append([max(0, min(9999, iid)), max(0, min(64, n))])
        else:
            return None
    for k in ("hot", "hp", "food", "sat"):
        v = 数据.get(k)
        if isinstance(v, (int, float)):
            干净[k] = max(0, min(20, round(float(v), 2)))
    if isinstance(数据.get("armor"), dict):
        a = 数据["armor"]
        干净["armor"] = {k: max(0, min(9999, int(a[k]))) for k in ("head", "chest", "legs", "feet")
                         if isinstance(a.get(k), (int, float))}
    ad = 数据.get("armorDur")
    if isinstance(ad, dict):
        干净["armorDur"] = {k: max(0, min(9999, round(float(ad[k]), 2)))
                             for k in ("head", "chest", "legs", "feet")
                             if isinstance(ad.get(k), (int, float))}
    bs = 数据.get("bedSpawn")
    if isinstance(bs, dict) and all(isinstance(bs.get(k), (int, float)) for k in ("x", "y", "z")):
        干净["bedSpawn"] = {"x": int(bs["x"]), "y": int(bs["y"]), "z": int(bs["z"])}
    return 干净


def 载永久世界():
    """启动时把上次的永久世界读回来；主文件没了就读备份"""
    房间 = 取房间(配置["永久房间码"])
    if 房间 is None:
        return
    candidates = [配置["永久世界存档"], 配置["永久世界存档"] + ".bak", 存档路径()]
    for p in candidates:
        try:
            with open(p, "r", encoding="utf-8") as f:
                数据 = json.load(f)
            if not 数据.get("seed") and not 数据.get("edits"):
                continue
            房间["seed"] = 数据.get("seed") or 房间["seed"]
            if 数据.get("seed"):
                房间["seed_locked"] = True
            房间["edits"] = {str(k): int(v) for k, v in (数据.get("edits") or {}).items()}
            print("[永久世界] 已载入 %d 处改动（%s）" % (len(房间["edits"]), p))
            return
        except FileNotFoundError:
            continue
        except Exception as e:
            print("[永久世界载入失败]", p, e)


async def 落盘任务(app):
    while True:
        await asyncio.sleep(配置["落盘间隔秒"])
        if 落盘脏:
            await asyncio.get_event_loop().run_in_executor(None, 存永久世界)
        if 背包脏:
            await asyncio.get_event_loop().run_in_executor(None, 存共享背包)


def now_ms():
    return int(time.time() * 1000)


def 新房间(码):
    永久 = 码 == 配置["永久房间码"]
    return {
        "code": 码,
        "public": 永久,       # 房主勾了「对外公开展示」才会出现在 /rooms 列表；永久世界常驻公开
        "permanent": 永久,    # 永久世界：空房不回收、种子和方块改动落盘
        "seed": 永久世界默认种子 if 永久 else "",
        "members": [],        # 连接列表，顺序即加入顺序
        "next_id": 1,
        "host": None,
        "host_key": "",
        "edits": {},          # "x,y,z" -> id
        "host_left": None,
        "empty_timer": None,
    }


def 是管理员(连接):
    """只看经过 supabase 验证的身份，昵称/uid 自报一概不算"""
    return bool(连接.get("verified")) and (
        连接.get("admin") is True
        or (连接.get("uid") or "") in 管理员UID
        or (连接.get("email") or "").lower() in 管理员邮箱
    )


def 玩家列表(房间, 排除=None):
    out = []
    for c in 房间["members"]:
        if c is 排除:
            continue
        # 还没握手的连接不露脸
        if not c["hs"] and not c["name"]:
            continue
        out.append({"id": c["id"], "name": c["name"], "skin": c["skin"], "skinData": c["skinData"],
                    "model": c.get("model", "steve"),
                    "uid": c.get("uid", ""), "verified": bool(c.get("verified")),
                    "admin": bool(c.get("admin")), "status": c.get("status", "")})
    return out


async def 发送(c, obj):
    if not c or c["closed"]:
        return
    try:
        await c["ws"].send_str(json.dumps(obj, ensure_ascii=False))
    except Exception:
        pass


async def 广播(房间, obj, 除了=None):
    text = json.dumps(obj, ensure_ascii=False)
    dead = []
    for c in list(房间["members"]):
        if c is 除了 or c["closed"]:
            continue
        try:
            await c["ws"].send_str(text)
        except Exception:
            dead.append(c)
    for c in dead:
        if c in 房间["members"]:
            房间["members"].remove(c)


def 取房间(码):
    r = 房间表.get(码)
    if r is None:
        if len(房间表) >= 配置["房间数上限"]:
            return None
        r = 新房间(码)
        房间表[码] = r
    return r


def 分配id(房间):
    已用 = {c["id"] for c in 房间["members"]}
    for i in range(1, 配置["每房人数上限"] + 1):
        if i not in 已用:
            return i
    return 0


def 清理房间(房间):
    if 房间.get("permanent"):
        return    # 永久世界永不回收，留房间壳和已落盘的改动
    if 房间.get("empty_timer"):
        try:
            房间["empty_timer"].cancel()
        except Exception:
            pass
        房间["empty_timer"] = None
    if 房间表.get(房间["code"]) is 房间:
        房间表.pop(房间["code"], None)


async def 关闭房间(房间, 原因):
    for c in list(房间["members"]):
        await 发送(c, {"t": "bye", "reason": 原因 or "房间已关闭"})
        c["closed"] = True
        try:
            await c["ws"].close()
        except Exception:
            pass
    房间["members"].clear()
    清理房间(房间)


async def 认房主(连接, 房间):
    if 房间.get("host_left_timer"):
        try:
            房间["host_left_timer"].cancel()
        except Exception:
            pass
        房间["host_left_timer"] = None
    房间["host"] = 连接
    连接["is_host"] = True
    if 房间.get("empty_timer"):
        try:
            房间["empty_timer"].cancel()
        except Exception:
            pass
        房间["empty_timer"] = None


def 解票据载荷(票):
    """只解 JWT 中间段拿 sub（账号 UUID），不在这里验签——验签交给 PostgREST。
    本站账号 JWT 是 login 自签的，GoTrue /auth/v1/user 验不了，但 PostgREST 认。"""
    try:
        seg = 票.split(".")
        if len(seg) != 3:
            return None
        s = seg[1] + "=" * (-len(seg[1]) % 4)
        p = json.loads(base64.urlsafe_b64decode(s.encode()).decode("utf-8"))
        return p if isinstance(p, dict) else None
    except Exception:
        return None


async def 验身份(票):
    """拿玩家 JWT 走 PostgREST RPC 验签。返回 {uid,email,name} 或 None（游客/票据无效）。

    为什么不用 /auth/v1/user：本站 JWT 是 login 自签 HS256，GoTrue 验不过（403 bad_jwt）。
    PostgREST 用同一套签名校验，真票调 fs_sandbox_status 返 200 logged:true，假票/anon 返 401。
    uid 用 payload 的 sub —— 账号 UUID，跟每次不同的 JWT 字符串无关，跨设备稳定。"""
    if not 票:
        return None
    p = 解票据载荷(票)
    uid = str((p or {}).get("sub") or "")
    if not uid:
        return None
    try:
        async with aiohttp.ClientSession() as s:
            async with s.post(
                SUPABASE_URL + "/rest/v1/rpc/fs_sandbox_status",
                headers={"apikey": SUPABASE_ANON, "Authorization": "Bearer " + 票,
                         "Content-Type": "application/json"},
                json={},
                timeout=aiohttp.ClientTimeout(total=6),
            ) as r:
                if r.status != 200:
                    return None
                d = await r.json()
                if not (isinstance(d, dict) and d.get("ok") is True and d.get("logged") is True):
                    return None
        # 昵称以账号名为准；email 本站 JWT 不带，留空（不参与背包键）
        return {
            "uid": uid,
            "email": "",
            "name": str((p or {}).get("username") or "")[:10],
        }
    except Exception:
        return None


# users 表里的 role / status 值。英文是站点现在用的，中文兼容直接在后台改过的情况。
管理员值 = {"admin", "administrator", "superadmin", "管理员"}
封禁值 = {"banned", "ban", "disabled", "suspended", "封禁"}
通过值 = {"approved", "active", "normal", "ok", "通过", "正常"}


def 归一(v):
    return str(v or "").strip().lower()


async def 查用户档(票, uid):
    """用玩家自己的 JWT 读 users 表里这一行（RLS 只放行本人）。读不到就当普通用户。"""
    if not 票 or not uid:
        return None
    try:
        url = SUPABASE_URL + "/rest/v1/users?select=id,role,status&id=eq." + quote(uid)
        async with aiohttp.ClientSession() as s:
            async with s.get(
                url,
                headers={"apikey": SUPABASE_ANON, "Authorization": "Bearer " + 票},
                timeout=aiohttp.ClientTimeout(total=6),
            ) as r:
                if r.status != 200:
                    return None
                行 = await r.json()
                return 行[0] if isinstance(行, list) and 行 else None
    except Exception:
        return None


async def 握手(连接, 房间, m):
    名 = str(m.get("name") or "").replace("<", "").replace(">", "").replace("&", "") \
        .replace('"', "").replace("'", "").strip()[:10] or ("玩家" + str(连接["id"]))
    连接["name"] = 名
    连接["hs"] = True
    # supabase 鉴权：验证通过就改用账号昵称并记 uid，广播带 uid，冒名的自报昵称会被覆盖
    连接["uid"] = ""
    连接["email"] = ""
    连接["verified"] = False
    票 = str(m.get("tok") or "")[:1600]
    身份 = await 验身份(票)
    if 身份:
        用户档 = await 查用户档(票, 身份["uid"])
        状态 = 归一((用户档 or {}).get("status"))
        角色 = 归一((用户档 or {}).get("role"))
        if 状态 in 封禁值 or 角色 in 封禁值:
            await 发送(连接, {"t": "err", "code": "banned", "msg": "账号已被封禁，不能联机"})
            return False
        连接["uid"] = 身份["uid"]
        连接["email"] = 身份["email"]
        连接["verified"] = True   # auth 已验过身份；users 行只决定封禁/管理员
        连接["admin"] = (角色 in 管理员值 or 状态 in 管理员值)
        连接["status"] = 状态 or "unknown"
        if 身份["name"]:
            连接["name"] = 身份["name"]
    连接["skin"] = m.get("skin", 0)
    连接["skinData"] = m.get("skinData") or ""
    连接["model"] = "alex" if m.get("model") == "alex" else "steve"
    密钥 = str(m.get("key") or "")[:64]
    想当房主 = bool(m.get("host"))

    if 想当房主:
        # 公开展示：房主握手时带 pub:1 才会出现在 /rooms 公共列表（客户端侧只对管理员展示开关）
        房间["public"] = bool(m.get("pub")) or 房间.get("permanent")

    # 永久世界：种子以服务器为准。能不能改只看 supabase 验证过的管理员，
    # 跟「是不是房主」无关；游客就算抢到房主也只能沿用服务器种子。
    握手种子 = m.get("seed") or ""
    if 房间.get("permanent"):
        if 想当房主 and 握手种子 and 握手种子 != 房间.get("seed"):
            if 是管理员(连接):
                房间["seed"] = 握手种子[:32]
                房间["seed_locked"] = True
                标记落盘(房间)
                print("[种子] 管理员 %s 设为 %s" % (连接["name"], 房间["seed"]))
            else:
                await 发送(连接, {"t": "err", "code": "denied",
                                   "msg": "公共共享世界的种子只有管理员能改"})
        握手种子 = 房间.get("seed") or 握手种子

    if 想当房主:
        if not 房间["host"] or 房间["host"]["closed"]:
            if not 房间["host_key"]:
                房间["host_key"] = 密钥
            if 密钥 and 房间["host_key"] and 密钥 != 房间["host_key"]:
                await 发送(连接, {"t": "err", "code": "badkey",
                                   "msg": "这个房间已经有房主了，换个房间码或直接加入"})
                return False
            await 认房主(连接, 房间)
        elif 密钥 and 房间["host_key"] and 密钥 == 房间["host_key"] and 房间["host"] is not 连接:
            # 原房主断线重连拿回房间
            旧 = 房间["host"]
            await 发送(旧, {"t": "bye", "reason": "房主在别处重新连上了"})
            旧["closed"] = True
            try:
                await 旧["ws"].close()
            except Exception:
                pass
            if 旧 in 房间["members"]:
                房间["members"].remove(旧)
            await 认房主(连接, 房间)
        else:
            await 发送(连接, {"t": "err", "code": "hosted",
                               "msg": "这个房间已经有房主了，换一个房间码，或直接加入"})
            return False
    elif not 房间["host"]:
        # 第一个进来的人自动当房主
        await 认房主(连接, 房间)

    host_id = 房间["host"]["id"] if 房间["host"] else 0
    host_name = 房间["host"]["name"] if (房间["host"] and 房间["host"] is not 连接) else ""
    edits = [[int(k.split(",")[0]), int(k.split(",")[1]), int(k.split(",")[2]), v]
             for k, v in 房间["edits"].items()]

    await 发送(连接, {
        "t": "w",
        "id": 连接["id"],
        "host": host_id,
        "room": 房间["code"],
        "perm": bool(房间.get("permanent")),
        "uid": 连接.get("uid", ""),          # 让客户端知道自己是否已验证，共享背包按这个键走
        "verified": bool(连接.get("verified")),
        "players": 玩家列表(房间, 排除=连接),
        "hostName": host_name,
        "edits": edits,
        "seed": 握手种子,
        # 永久世界按账号下发背包；游客没 uid 就拿不到，仍用自己本地档
        "bag": 共享背包.get(连接["uid"]) if (房间.get("permanent") and 连接.get("verified")
                                              and 连接.get("uid")) else None,
    })
    await 广播(房间, {"t": "j", "id": 连接["id"], "name": 连接["name"],
                       "skin": 连接["skin"], "skinData": 连接["skinData"],
                       "model": 连接.get("model", "steve"),
                       "uid": 连接.get("uid", ""), "verified": bool(连接.get("verified"))}, 除了=连接)
    print("[加入] %s #%d %s%s 在线 %d" % (
        房间["code"], 连接["id"], 连接["name"],
        "（房主）" if 房间["host"] is 连接 else "", len(房间["members"])))
    return True


async def 断开(连接):
    if 连接.get("done"):
        return
    连接["done"] = True
    房间 = 连接.get("room")
    if not 房间:
        return
    连接["closed"] = True
    if 连接 in 房间["members"]:
        房间["members"].remove(连接)

    if 房间["host"] is 连接:
        房间["host"] = None
        print("[房主离线] %s，等待 %ds 认回" % (房间["code"], 配置["房主断线宽限毫秒"] // 1000))

        async def 宽限():
            try:
                await asyncio.sleep(配置["房主断线宽限毫秒"] / 1000.0)
            except asyncio.CancelledError:
                return
            房间["host_left_timer"] = None
            if 房间["host"]:
                return
            if not 房间["members"]:
                清理房间(房间)
                return
            # 房主没回来，扶最早进来的人当房主
            下一个 = 房间["members"][0]
            await 认房主(下一个, 房间)
            await 广播(房间, {"t": "host", "id": 下一个["id"]})
            print("[换房主] %s 交给 #%d %s" % (房间["code"], 下一个["id"], 下一个["name"]))

        房间["host_left_timer"] = asyncio.ensure_future(宽限())
    else:
        await 广播(房间, {"t": "l", "id": 连接["id"], "name": 连接["name"]})

    print("[离开] %s #%d %s 在线 %d" % (房间["code"], 连接["id"], 连接["name"], len(房间["members"])))

    if not 房间["members"] and not 房间.get("permanent"):
        async def 回收():
            try:
                await asyncio.sleep(配置["空房保留毫秒"] / 1000.0)
            except asyncio.CancelledError:
                return
            房间["empty_timer"] = None
            if not 房间["members"]:
                print("[回收] 房间 %s" % 房间["code"])
                清理房间(房间)

        if 房间.get("empty_timer"):
            try:
                房间["empty_timer"].cancel()
            except Exception:
                pass
        房间["empty_timer"] = asyncio.ensure_future(回收())


async def ws_handler(request):
    # 房间码在 URL 里，和 Node 版一致
    码 = (request.match_info.get("code") or "").upper()
    if not 房间码规则.match(码):
        return web.Response(status=400, text="房间码只能是 4~12 位字母或数字")

    ws = web.WebSocketResponse(heartbeat=25, max_msg_size=配置["单条消息字节上限"])
    await ws.prepare(request)

    房间 = 取房间(码)
    if 房间 is None:
        await ws.send_str(json.dumps({"t": "err", "code": "full", "msg": "房间数已达上限"}))
        await ws.close()
        return ws

    连接 = {
        "ws": ws, "id": 分配id(房间), "name": "", "hs": False, "closed": False,
        "done": False, "is_host": False, "room": 房间, "skin": 0, "skinData": "",
        "model": "steve", "count": 0, "count_start": now_ms(), "warned": False,
    }
    if 连接["id"] == 0:
        await ws.send_str(json.dumps({"t": "err", "code": "full", "msg": "房间人数已满"}))
        await ws.close()
        return ws
    房间["members"].append(连接)

    try:
        async for msg in ws:
            if msg.type != WSMsgType.TEXT:
                if msg.type in (WSMsgType.ERROR, WSMsgType.CLOSE, WSMsgType.CLOSED):
                    break
                continue
            if len(msg.data) > 配置["单条消息字节上限"]:
                continue
            try:
                data = json.loads(msg.data)
            except Exception:
                continue
            if not isinstance(data, dict) or not isinstance(data.get("t"), str):
                continue

            房间["活动"] = now_ms()
            # 限流
            now = now_ms()
            if now - 连接["count_start"] > 60000:
                连接["count_start"] = now
                连接["count"] = 0
            连接["count"] += 1
            if 连接["count"] > 配置["单连接消息上限每分钟"]:
                if not 连接["warned"]:
                    连接["warned"] = True
                    await 发送(连接, {"t": "err", "code": "rate", "msg": "消息发太快了，先歇一下"})
                continue

            t = data["t"]
            if t == "hi":
                await 握手(连接, 房间, data)
                continue
            if t == "blk":
                x, y, z = data.get("x"), data.get("y"), data.get("z")
                if not all(isinstance(v, (int, float)) for v in (x, y, z)):
                    continue
                x, y, z = int(x), int(y), int(z)
                键 = "%d,%d,%d" % (x, y, z)
                if 键 not in 房间["edits"] and len(房间["edits"]) >= 配置["单房方块改动上限"]:
                    continue
                房间["edits"][键] = int(data.get("id") or 0)
                if 房间.get("permanent"):
                    标记落盘()
                await 广播(房间, {"t": "blk", "x": x, "y": y, "z": z,
                                   "id": int(data.get("id") or 0), "from": 连接["id"]}, 除了=连接)
                continue
            if t == "bag":
                # 只有永久世界、 supabase 已验证的账号才能存共享背包；按 uid 不按昵称/设备
                if not (房间.get("permanent") and 连接.get("verified") and 连接.get("uid")):
                    continue
                干净 = 规范背包(data.get("d"))
                if 干净 is None:
                    continue
                共享背包[连接["uid"]] = 干净
                标记背包落盘()
                # 同账号的其他在线设备也更新，多端实时一致
                for c in list(房间["members"]):
                    if c is 连接 or c["closed"] or not c.get("verified"):
                        continue
                    if c.get("uid") == 连接["uid"]:
                        await 发送(c, {"t": "bag", "d": 干净, "from": 连接["id"]})
                continue
            if t == "ping":
                await 发送(连接, {"t": "pong", "n": data.get("n")})
                continue
            if not 连接["hs"]:
                continue
            # st / mb / hit / hurt / chat …… 原样转发
            out = dict(data)
            if t == "st" and 房间.get("host") is not 连接:
                out.pop("seed", None)                # 种子只能由房主同步，访客带的不信
            out["from"] = 连接["id"]
            out["uid"] = 连接.get("uid", "")          # 广播统一带账号 ID，客户端可识别冒名
            out["name"] = 连接["name"]                # 昵称以服务端为准
            await 广播(房间, out, 除了=连接)
    finally:
        await 断开(连接)
    return ws


# ---------- MC Java 转接层：WS ↔ TCP 纯字节搬运 ----------
async def mc_handler(request):
    """浏览器 WebSocket ↔ Java 服务器 TCP 的透明桥。

    URL: /mc/<key>?host=<host>&port=<port>
    key 为本会话标识（数字/字母），只用于计数与限流，不涉及房间/存档。
    进来的二进制帧原样写进 TCP；TCP 读到的数据原样发回二进制帧。
    """
    key = re.sub(r"[^A-Za-z0-9_-]", "", request.match_info.get("key", ""))[:64]
    ws = web.WebSocketResponse(heartbeat=25, max_msg_size=配置["单条消息字节上限"],
                               autoping=True)
    await ws.prepare(request)

    host = request.query.get("host", "").strip().lower()
    try:
        port = int(request.query.get("port", ""))
    except (TypeError, ValueError):
        port = 0

    # 白名单：只允许预设的 Java 服地址/端口，挡 SSRF
    if host not in MC_ALLOW_HOSTS or port not in MC_ALLOW_PORTS:
        await ws.send_json({"t": "mcerr", "msg": "目标地址不在白名单"})
        await ws.close()
        return ws

    # 单 IP 并发会话上限，防止一个人开几百条把中继拖垮
    ip = request.remote or "?"
    live = [s for s in MC_SESSION.values() if not s["done"] and s["ip"] == ip]
    if len(live) >= 3:
        await ws.send_json({"t": "mcerr", "msg": "同时连接的会话太多（上限 3）"})
        await ws.close()
        return ws

    st = {"ip": ip, "up": 0, "down": 0, "done": False, "started": time.time()}
    MC_SESSION[key or ("anon-" + str(id(ws)))] = st
    reader = writer = None
    tasks = []

    async def 收浏览器():
        async for msg in ws:
            if msg.type == WSMsgType.BINARY:
                st["up"] += len(msg.data)
                if st["up"] > MC_MAX_SESSION_BYTES:
                    await ws.send_json({"t": "mcerr", "msg": "上行流量超限"})
                    break
                if writer and not writer.is_closing():
                    writer.write(msg.data)
                    await writer.drain()
            elif msg.type in (WSMsgType.ERROR, WSMsgType.CLOSE, WSMsgType.CLOSED):
                break

    async def 收Java服():
        while True:
            data = await reader.read(65536)
            if not data:
                break
            st["down"] += len(data)
            if st["down"] > MC_MAX_SESSION_BYTES:
                await ws.send_json({"t": "mcerr", "msg": "下行流量超限"})
                break
            await ws.send_bytes(data)

    try:
        reader, writer = await asyncio.wait_for(
            asyncio.open_connection(host, port), timeout=MC_CONNECT_TIMEOUT)
        await ws.send_json({"t": "mcopen", "host": host, "port": port})
        tasks = [asyncio.ensure_future(收浏览器()), asyncio.ensure_future(收Java服())]
        done, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for t in pending:
            t.cancel()
    except asyncio.TimeoutError:
        await ws.send_json({"t": "mcerr", "msg": "连接 Java 服务器超时"})
    except Exception as e:
        await ws.send_json({"t": "mcerr", "msg": "连接失败：" + str(e)[:120]})
    finally:
        st["done"] = True
        for t in tasks:
            if not t.done():
                t.cancel()
        if writer and not writer.is_closing():
            writer.close()
        await ws.close()
    return ws


async def mcprobe(request):
    """自检：从中继侧发一个 MC status ping，验证 TCP 出站能不能到 Java 服。"""
    host = request.query.get("host", "").strip().lower()
    try:
        port = int(request.query.get("port", ""))
    except (TypeError, ValueError):
        port = 0
    if host not in MC_ALLOW_HOSTS or port not in MC_ALLOW_PORTS:
        return web.json_response({"ok": False, "msg": "目标地址不在白名单"}, status=400)

    def vi(n):
        out = bytearray()
        while True:
            b = n & 0x7f
            n >>= 7
            out.append(b | (0x80 if n else 0))
            if not n:
                return bytes(out)

    def pkt(pid, body):
        p = vi(pid) + body
        return vi(len(p)) + p

    try:
        reader, writer = await asyncio.wait_for(
            asyncio.open_connection(host, port), timeout=MC_CONNECT_TIMEOUT)
        h = host.encode()
        # 握手：协议 777（26.3）+ host + port + nextState=1(status)
        hs = pkt(0, vi(777) + vi(len(h)) + h + struct.pack(">H", port) + b"\x01")
        writer.write(hs + pkt(0, b""))
        await writer.drain()
        data = await asyncio.wait_for(reader.read(65536), timeout=MC_CONNECT_TIMEOUT)
        writer.close()
        i = data.find(b'{"')
        if i < 0:
            return web.json_response({"ok": False, "msg": "没收到 status 响应", "raw": data[:80].hex()})
        obj = json.loads(data[i:].decode("utf-8", "replace"))
        return web.json_response({"ok": True, "host": host, "port": port, "status": obj},
                                 headers={"Access-Control-Allow-Origin": "*"})
    except Exception as e:
        return web.json_response({"ok": False, "msg": str(e)[:200]}, status=502)


async def healthz(request):
    return web.json_response({
        "ok": True,
        "rooms": len(房间表),
        "players": sum(len(r["members"]) for r in 房间表.values()),
        "uptime": int(time.time() - START),
        "engine": "python-aiohttp",
    })


async def rooms(request):
    """公共房间列表：只列房主勾了「对外公开展示」的房间，供大厅展示"""
    out = []
    for r in 房间表.values():
        if not r.get("public"):
            continue
        host = r.get("host")
        out.append({
            "room": r["code"],
            "host": (host["name"] if host and not host["closed"] else "") or ("官方共享世界" if r.get("permanent") else "?"),
            "n": len([c for c in r["members"] if not c["closed"]]),
            "max": 配置["每房人数上限"],
            "perm": bool(r.get("permanent")),
        })
    out.sort(key=lambda x: -x["n"])
    return web.json_response({"rooms": out}, headers={"Access-Control-Allow-Origin": "*"})


async def index(request):
    return web.Response(
        text="小小沙盒中继在线\n健康检查：/healthz\n连接：wss://本域名/room/房间码\n",
        content_type="text/plain", headers={"Access-Control-Allow-Origin": "*"})


def main():
    app = web.Application()
    app.router.add_get("/", index)
    app.router.add_get("/healthz", healthz)
    app.router.add_get("/rooms", rooms)
    # MC Java 服务器转接层：WS 透明桥 + TCP 出站自检
    app.router.add_get("/mcprobe", mcprobe)
    app.router.add_get("/mc/{key}", mc_handler)
    # 兼容 /room/CODE 和 /room/CODE/（Node 版两种都收）
    app.router.add_get("/room/{code}", ws_handler)
    app.router.add_get("/room/{code}/", ws_handler)

    async def 启动(app):
        载永久世界()
        载共享背包()
        app["落盘"] = asyncio.ensure_future(落盘任务(app))

    async def 停止(app):
        app["落盘"].cancel()
        存永久世界()    # 关停前把最后的改动写盘
        存共享背包()    # 背包也一起落盘

    app.on_startup.append(启动)
    app.on_cleanup.append(停止)
    port = int(os.environ.get("PORT", "8080"))
    # print 不能置 None：发布脚本靠启动日志里的 "Running on" 判定服务已就绪
    web.run_app(app, host="0.0.0.0", port=port, print=lambda s: print(s, flush=True))


if __name__ == "__main__":
    main()
