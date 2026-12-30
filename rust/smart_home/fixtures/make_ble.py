#!/usr/bin/env python3
"""The other side of the Bluetooth protocols and Tuya's Wi-Fi announcements, written from the published descriptions with
`cryptography` and tinytuya, not from our Rust. python3 make_ble.py > ble.json"""
import base64, hashlib, json, struct
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from cryptography.hazmat.primitives.ciphers.aead import AESCCM
from tinytuya.core import TuyaMessage, pack_message
from tinytuya.core.crypto_helper import AESCipher
import tinytuya

md5 = lambda b: hashlib.md5(b).digest()


def cbc(key, iv, b, pkcs=False):
    n = 16 - len(b) % 16
    b += bytes([n]) * n if pkcs else b"\0" * (n % 16)
    e = Cipher(algorithms.AES(key), modes.CBC(iv)).encryptor()
    return e.update(b) + e.finalize()


# --- Shelly BLU: an H&T that is sealed
def bthome():
    key, mac, info, counter = bytes.fromhex("231d39c1d7cc1ab1aee224cd096db932"), bytes.fromhex("a80300112233"), b"\x41", struct.pack("<I", 77)
    plain = bytes.fromhex("0007" "0164" "2e28" "45f6ff" "3a01")   # packet 7, battery 100, humidity 40, -1.0 C, button press
    s = AESCCM(key, tag_length=4).encrypt(mac + b"\xd2\xfc" + info + counter, plain, None)
    d = b"\xd2\xfc" + info + s[:-4] + counter + s[-4:]
    return (b"\x02\x01\x06" + bytes([len(d) + 1, 0x16]) + d).hex()


# --- Tuya BLE
KEY, ID, UUID, PRODUCT = "0123456789abcdef", "bf0000000000000000test", "uuid000000000001", "blliqpsj"
SRAND, LOGIN = b"srand!", md5(KEY[:6].encode())
SESSION = md5(KEY[:6].encode() + SRAND)


def crc(b):
    c = 0xFFFF
    for x in b:
        c ^= x
        for _ in range(8):
            c = (c >> 1) ^ 0xA001 if c & 1 else c >> 1
    return c


def varint(n):
    o = b""
    while True:
        o += bytes([n & 0x7F | (0x80 if n > 127 else 0)])
        n >>= 7
        if not n:
            return o


def packets(seq, reply, code, data, flag, key, iv):
    f = struct.pack(">IIHH", seq, reply, code, len(data)) + data
    e = bytes([flag]) + iv + cbc(key, iv, f + struct.pack(">H", crc(f)))
    out, n = [], 0
    while e:
        h = varint(n) + (varint(len(e)) + b"\x30" if n == 0 else b"")
        out.append((h + e[:20 - len(h)]).hex())
        e, n = e[20 - len(h):], n + 1
    return out


def tuya_ble():
    iv, one = b"\x33" * 16, b"\x11" * 16            # ours are all 0x11 in the test
    us = lambda seq, reply, code, data, flag=5, key=SESSION: packets(seq, reply, code, data, flag, key, one)
    it = lambda seq, reply, code, data, flag=5, key=SESSION: packets(seq, reply, code, data, flag, key, iv)
    info = bytes([1, 2, 3, 0, 0, 1]) + SRAND + bytes([1, 0]) + b"A" * 32
    k = md5(PRODUCT.encode())
    man = struct.pack("<H", 0x07D0) + bytes([0x80, 3, 0, 0, 0, 0]) + cbc(k, k, UUID.encode())
    adv = b"\x02\x01\x06" + bytes([len(PRODUCT) + 4, 0x16]) + struct.pack("<H", 0xA201) + b"\0" + PRODUCT.encode() + bytes([len(man) + 1, 0xFF]) + man
    dps = bytes([1, 1, 1, 1]) + bytes([2, 2, 4]) + struct.pack(">i", -55) + bytes([8, 4, 1, 2]) + bytes([9, 3, 2]) + b"ok" + bytes([10, 0, 2, 0xAB, 0xCD])
    return {"advert": adv.hex(),
        "ask_info": us(1, 0, 0, b"", 4, LOGIN), "info": it(1, 1, 0, info, 4, LOGIN),
        "info4": it(1, 1, 0, info[:2] + b"\x04" + info[3:], 4, LOGIN),
        "ask_pair": us(2, 0, 1, (UUID + KEY[:6] + ID).encode().ljust(44, b"\0")), "paired": it(2, 2, 1, b"\0"), "refused": it(2, 2, 1, b"\1"),
        "points": it(3, 0, 0x8001, dps), "points_ack": us(3, 3, 0x8001, b""),
        "signed": it(4, 0, 0x8005, bytes([0, 9, 1]) + b"\x01" + struct.pack(">I", 1798600000) + bytes([1, 1, 1, 0])), "signed_ack": us(4, 4, 0x8005, bytes([0, 9, 1, 0])),
        "time": it(5, 0, 0x8012, b""), "time_ack": us(5, 5, 0x8012, bytes([26, 12, 30, 10, 6, 40, 2]) + struct.pack(">h", 700)),
        "set": us(6, 0, 2, bytes([1, 1, 1, 1, 2, 2, 4]) + struct.pack(">i", 40)), "set_ok": it(6, 6, 2, b"\0")}


# --- Sonoff's control service (L2)
def sonoff():
    key, app, dev = "1f2e3d4c-aaaa-bbbb-cccc-0123456789ab", "11111111-1111-4111-9111-111111111111", "device-code-77"
    f = lambda cmd, t: (lambda d: struct.pack("<HH", cmd, len(d)) + d)(base64.b64encode(cbc(md5(key.encode()), b"0000000000000000", t.encode(), True))).hex()
    m = {"sequence": "1798600000000", "userAgent": "app", "action": "update", "deviceid": "1001", "apikey": key, "selfApikey": "acc", "params": {"switch": "on"}}
    return {"key": key, "hello": f(0, app), "theirs": f(1, dev), "token": f(2, f"{app}_{dev}"), "accepted": "0300010000", "refused": "0300010001",
        "set": f(15, json.dumps(m, separators=(",", ":"), sort_keys=True)), "done": f(16, '{"error":0,"sequence":"1798600000000"}'), "state": f(16, '{"action":"update","params":{"switch":"off","bright":50}}')}


def r5(button, action, count, r=0x5A):
    y = [6, 1, count, 0xDE, 0xAD, 0xBE, 0xEF, 0, 3, button - 1, action, 1, 2, 3, 0]
    x = y[:7] + [b ^ r for b in y[7:]] + [r]
    return ("0201021B05FFFFEE1BC878F64A" + bytes(a ^ b for a, b in zip(x, bytes.fromhex("4192532AFCABCE260D1E9978002299DE"))).hex() + "0000").lower()


# --- Tuya on the Wi-Fi: how a plug announces itself
def announce():
    o = {}
    for ver in ("3.3", "3.5"):
        t = json.dumps({"ip": "192.168.1.50", "gwId": ID, "active": 2, "encrypt": True, "productKey": "keyabc", "version": ver}).encode()
        if ver == "3.5":
            b = pack_message(TuyaMessage(0, 0x13, None, b"\0\0\0\0" + t, 0, True, 0x6699, b"\x22" * 12), hmac_key=tinytuya.udpkey)
        else:
            b = pack_message(TuyaMessage(0, 0x13, None, b"\0\0\0\0" + AESCipher(tinytuya.udpkey).encrypt(t, False), 0, True, 0x55AA, None))
        o[ver] = b.hex()
    return o


print(json.dumps({"bthome": bthome(), "tuya_ble": tuya_ble(), "sonoff": sonoff(), "r5": [r5(1, 0, 5), r5(6, 2, 6), r5(3, 1, 8, 0)], "announce": announce()}, indent=1))
