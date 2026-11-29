#!/usr/bin/env python3
# 小小沙盒 · Python 中继（WorkBuddy 发布用）
# 单端口同时提供 HTTP 健康检查与 WebSocket 房间中继，和 Node 版协议完全一致。
import asyncio
import json
import os
import time

from aiohttp import web, WSMsgType

ROOMS = {}
IDLE_GRACE = 20          # 房主掉线宽限，和 Node 版一致
START = time.time()


def now_ms():
    return int(time.time() * 1000)


def new_room(code):
    return {
        "code": code,
        "members": {},       # ws -> {"id": int, "name": str, "host": bool}
        "next_id": 2,
        "key": None,
        "edits": [],
        "host_left": None,
    }


async def broadcast(room, payload, skip=None):
    text = json.dumps(payload, ensure_ascii=False)
    dead = []
    for ws in list(room["members"].keys()):
        if ws is skip:
            continue
        try:
            await ws.send_str(text)
        except Exception:
            dead.append(ws)
    for ws in dead:
        room["members"].pop(ws, None)


async def send(ws, payload):
    try:
        await ws.send_str(json.dumps(payload, ensure_ascii=False))
    except Exception:
        pass


def member_list(room):
    return [{"id": m["id"], "name": m["name"]} for m in room["members"].values()]


async def ws_handler(request):
    ws = web.WebSocketResponse(heartbeat=25, max_msg_size=1 << 20)
    await ws.prepare(request)
    room = None
    me = None
    try:
        async for msg in ws:
            if msg.type == WSMsgType.TEXT:
                try:
                    data = json.loads(msg.data)
                except Exception:
                    continue
                t = data.get("t")

                if t == "j":                     # 加入房间
                    code = str(data.get("room") or "default")[:32]
                    room = ROOMS.get(code)
                    if room is None:
                        room = new_room(code)
                        ROOMS[code] = room
                    as_host = bool(data.get("host")) and not any(
                        m["host"] for m in room["members"].values())
                    me = {"id": 1 if as_host else room["next_id"], "name": data.get("name") or "玩家", "host": as_host}
                    if not as_host:
                        room["next_id"] += 1
                    if as_host:
                        room["key"] = data.get("key")
                        room["host_left"] = None
                    room["members"][ws] = me
                    await send(ws, {
                        "t": "w", "id": me["id"], "room": code, "host": as_host,
                        "players": [{"id": m["id"], "name": m["name"]} for m in room["members"].values()],
                        "edits": room["edits"],
                        "seed": data.get("seed") or "",
                    })
                    await broadcast(room, {"t": "j", "id": me["id"], "name": me["name"],
                                           "skin": data.get("skin"), "skinData": data.get("skinData")}, skip=ws)

                elif t == "blk" and room:       # 方块改动
                    e = [data.get("x"), data.get("y"), data.get("z"), data.get("id")]
                    room["edits"].append(e)
                    if len(room["edits"]) > 6000:
                        room["edits"] = room["edits"][-6000:]
                    await broadcast(room, {"t": "blk", "x": e[0], "y": e[1], "z": e[2], "id": e[3],
                                           "from": me["id"] if me else 0}, skip=ws)

                elif t == "st" and room:        # 位置同步
                    data["from"] = me["id"] if me else 0
                    data["name"] = me["name"] if me else ""
                    await broadcast(room, data, skip=ws)

                elif room:                      # 其它（聊天、伤害、怪物等）原样转发
                    if me and "from" not in data:
                        data["from"] = me["id"]
                        data["name"] = me["name"]
                    await broadcast(room, data, skip=ws)

            elif msg.type == WSMsgType.ERROR:
                break
    finally:
        if room and ws in room["members"]:
            left = room["members"].pop(ws)
            await broadcast(room, {"t": "bye", "id": left["id"]})
            if left["host"]:
                room["host_left"] = now_ms()
            if not room["members"]:
                ROOMS.pop(room["code"], None)
    return ws


async def healthz(request):
    return web.json_response({
        "ok": True,
        "rooms": len(ROOMS),
        "uptime": int(time.time() - START),
        "engine": "python-aiohttp",
    })


async def index(request):
    return web.Response(text="小小沙盒中继在线\n健康检查：/healthz\n", content_type="text/plain",
                        headers={"Access-Control-Allow-Origin": "*"})


def main():
    app = web.Application()
    app.router.add_get("/", index)
    app.router.add_get("/healthz", healthz)
    app.router.add_get("/room/{code}", ws_handler)
    app.router.add_get("/ws", ws_handler)
    app.router.add_get("/{code}", ws_handler)
    port = int(os.environ.get("PORT", "8080"))
    # print 不能置 None：发布脚本靠启动日志里的 "Running on" 判定服务已就绪
    web.run_app(app, host="0.0.0.0", port=port, print=lambda s: print(s, flush=True))


if __name__ == "__main__":
    main()
