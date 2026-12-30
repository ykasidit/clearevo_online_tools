#!/usr/bin/env python3
"""The other side of each protocol, by other people's code: Tuya frames by tinytuya, Sonoff's sealing by `cryptography`,
Shelly's digest by hashlib. pip install tinytuya cryptography; python3 make_fixtures.py > peers.json
With --check FILE: decodes the frames our side sent (written by SMART_HOME_DUMP=FILE cargo test) with tinytuya."""
import base64, hashlib, hmac, json, sys
from cryptography.hazmat.primitives import padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from tinytuya.core import AESCipher, TuyaMessage, pack_message, unpack_message
from tinytuya.core import header as H

KEY, ID = b"0123456789abcdef", "bf0000000000000000test"
LOCAL, REMOTE = b"\x11" * 16, bytes(range(16))   # our side's random bytes are all 0x11 in the test
P55, P66 = 0x000055AA, 0x00006699
xor = lambda a, b: bytes(x ^ y for x, y in zip(a, b))


def session(ver):
    n = xor(LOCAL, REMOTE)
    if ver == "3.4":
        return AESCipher(KEY).encrypt(n, False, pad=False)
    if ver == "3.5":
        return AESCipher(KEY).encrypt(n, False, pad=False, iv=LOCAL[:12])[12:28]
    return KEY


def device_frame(ver, cmd, seq, payload, key):
    """As a plug sends it: a return code, then the body."""
    if ver == "3.5":
        return pack_message(TuyaMessage(seq, cmd, None, b"\0\0\0\0" + payload, 0, True, P66, b"\x22" * 12), hmac_key=key)
    body = b"\0\0\0\0" + AESCipher(key).encrypt(payload, False)
    return pack_message(TuyaMessage(seq, cmd, None, body, 0, True, P55, None), hmac_key=key if ver == "3.4" else None)


def tuya(ver):
    sk, o = session(ver), {"version": ver}
    if ver in ("3.4", "3.5"):
        o["neg"] = device_frame(ver, H.SESS_KEY_NEG_RESP if hasattr(H, "SESS_KEY_NEG_RESP") else 4, 1, REMOTE + hmac.new(KEY, LOCAL, hashlib.sha256).digest(), KEY).hex()
    dps = {"1": True, "18": 435, "19": 1002, "20": 2301}
    v = ver.encode() + b"\0" * 12
    if ver == "3.3":
        o["status"] = device_frame(ver, 10, 2, json.dumps({"devId": ID, "dps": dps}).encode(), sk).hex()
        body = b"\0\0\0\0" + v + AESCipher(sk).encrypt(json.dumps({"dps": {"1": False}}).encode(), False)
        o["push"] = pack_message(TuyaMessage(0, 8, None, body, 0, True, P55, None)).hex()
    else:
        o["status"] = device_frame(ver, 16, 2, json.dumps({"dps": dps}).encode(), sk).hex()
        o["push"] = device_frame(ver, 8, 3, v + json.dumps({"protocol": 4, "t": 1, "data": {"dps": {"1": False}}}).encode(), sk).hex()
    return o


def sonoff():
    dk, iv, text = "0a1b2c3d-1111-2222-3333-444455556666", bytes(range(16)), '{"switch":"on","power":1234}'
    p = padding.PKCS7(128).padder()
    e = Cipher(algorithms.AES(hashlib.md5(dk.encode()).digest()), modes.CBC(iv)).encryptor()
    b = lambda t: base64.b64encode(e.update(p.update(t.encode()) + p.finalize()) + e.finalize()).decode()
    sealed = b(text)
    p, e = padding.PKCS7(128).padder(), Cipher(algorithms.AES(hashlib.md5(dk.encode()).digest()), modes.CBC(iv)).encryptor()
    return {"devicekey": dk, "iv": base64.b64encode(iv).decode(), "state": sealed, "off": b('{"switch":"off"}')}


def shelly():
    s = lambda t: hashlib.sha256(t.encode()).hexdigest()
    realm, nonce, pw = "shellyplus1pm-a8032abe0000", "1625038762", "secret pass"
    ha1 = s(f"admin:{realm}:{pw}")
    r = lambda a2, nc: s(f"{ha1}:{nonce}:{nc}:313273957:auth:{s(a2)}")
    return {"realm": realm, "nonce": nonce, "password": pw, "http": r("POST:/rpc", "00000001"), "ws": r("dummy_method:dummy_uri", "0000001f")}


if sys.argv[1:2] == ["--check"]:
    for ver, frames in json.load(open(sys.argv[2])).items():
        sk = session(ver)
        for name, h in frames.items():
            m = unpack_message(bytes.fromhex(h), hmac_key=None if ver == "3.3" else KEY if name.startswith("neg") else sk, no_retcode=True)
            assert m.crc_good, (ver, name)
            t = m.payload
            if ver != "3.5":
                t = t[15:] if t.startswith(b"3.3") else t
                t = AESCipher(KEY if name.startswith("neg") else sk).decrypt(t, False, decode_text=False)
            print(ver, name, "cmd", m.cmd, "seq", m.seqno, t)
            if name == "neg_start":
                assert t == LOCAL
            elif name == "neg_finish":
                assert t == hmac.new(KEY, REMOTE, hashlib.sha256).digest()
            elif name == "set":
                j = json.loads(t[t.index(b"{"):])
                assert (j.get("dps") or j["data"]["dps"]) == {"1": True}, j
    print("tinytuya reads all of them")
else:
    print(json.dumps({"tuya": [tuya(v) for v in ("3.3", "3.4", "3.5")], "sonoff": sonoff(), "shelly": shelly()}, indent=1))
