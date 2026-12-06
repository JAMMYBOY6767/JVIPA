"""The real JARVIS local API (jammyvoice.api.server + api.phones) with stand-in hooks, for the
app's integration test. Run with JammyVoice's Python. Prints one JSON line: the port and a
pairing code. Then serves until stdin closes.

Hooks: a push-to-talk recording is played straight back (through the real RemotePlayer), so the
test can compare bytes. Commands: "music <q>" asks the phone to open music and says what the phone
reported; "forget" unpairs every phone; anything else is accepted silently.
"""

import asyncio
import json
import socket
import sys
import tempfile
from pathlib import Path

from jammyvoice.api.phones import Phones, RemotePlayer
from jammyvoice.api.server import LocalApi, PhoneHooks
from jammyvoice.core.events import Event, EventBus


async def main() -> None:
    bus = EventBus()
    bus.bind(asyncio.get_running_loop())
    phones = Phones(Path(tempfile.mkdtemp()) / "phones.json")
    api: LocalApi

    def say(text: str) -> None:
        bus.publish(Event("say", "t1", {"text": text}))

    def audio(pcm, link):
        async def echo():
            async def one():
                yield pcm
            await RemotePlayer(link, "echo").play(one(), 16000)
        asyncio.ensure_future(echo())
        return None

    def command(text, link):
        if text.startswith("music "):
            async def music():
                res = await link.ask({"action": "open_music", "query": text[6:], "kind": "search"}, timeout=3)
                say(json.dumps(res))
            asyncio.ensure_future(music())
        elif text == "forget":
            phones.forget_all()
            asyncio.ensure_future(api.drop_phones())
        elif text == "busy":
            return "Jarvis is still starting up."
        return None

    def answer(yes, link):
        bus.publish(Event("show", None, {"text": f"answer {'yes' if yes else 'no'}"}))

    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    api = LocalApi(bus, "t" * 32, status=lambda: {"state": "idle", "busy": False}, command=lambda t: None,
                   stop=lambda: bus.publish(Event("state", None, {"state": "idle"})), port=port, phones=phones,
                   phone_hooks=PhoneHooks(command=command, audio=audio, answer=answer, gone=lambda link: None))
    await api.start()
    print(json.dumps({"port": port, "code": phones.new_code()}), flush=True)
    await asyncio.get_running_loop().run_in_executor(None, sys.stdin.read)
    await api.aclose()


asyncio.run(main())
