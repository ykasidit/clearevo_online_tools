//! What the Android service says while no page is open: the notification, the phone's own alerts. English and Thai.
// Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any later
// version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
const WORDS: [(&str, &str, &str); 30] = [
    ("watching_1", "Watching 1 battery", "กำลังเฝ้าดูแบตเตอรี่ 1 ลูก"),
    (
        "watching_n",
        "Watching {n} batteries",
        "กำลังเฝ้าดูแบตเตอรี่ {n} ลูก",
    ),
    ("sharing", "sharing", "กำลังแชร์"),
    (
        "sharing_waits",
        "sharing waits for the internet",
        "การแชร์รออินเทอร์เน็ต",
    ),
    ("sharing_starts", "sharing starts", "กำลังเริ่มแชร์"),
    ("no_reading", "no reading", "ยังไม่มีข้อมูล"),
    ("starting", "Starting", "กำลังเริ่ม"),
    ("exit", "Exit app", "ออกจากแอป"),
    ("ch_watch", "Watching", "การเฝ้าดู"),
    ("ch_alert", "Battery alerts", "แจ้งเตือนแบตเตอรี่"),
    ("ch_urgent", "Urgent battery alerts", "แจ้งเตือนแบตเตอรี่เร่งด่วน"),
    (
        "refused_title",
        "BatRay is not watching",
        "BatRay ไม่ได้เฝ้าดูอยู่",
    ),
    (
        "refused",
        "Tap to open it: Android let it start only from the screen",
        "แตะเพื่อเปิด: Android ให้เริ่มได้จากหน้าจอเท่านั้น",
    ),
    ("phone_title", "BatRay phone", "โทรศัพท์ที่ใช้ BatRay"),
    (
        "phone_low",
        "The phone's battery is low: {pct} %",
        "แบตเตอรี่โทรศัพท์เหลือน้อย: {pct} %",
    ),
    (
        "phone_unplugged",
        "The phone is off its charger ({pct} %)",
        "โทรศัพท์ไม่ได้ชาร์จอยู่ ({pct} %)",
    ),
    (
        "phone_plugged",
        "The phone is charging again ({pct} %)",
        "โทรศัพท์กลับมาชาร์จแล้ว ({pct} %)",
    ),
    ("viewer_joined", "Viewer joined", "มีผู้ชมเข้ามา"),
    ("viewer_left", "Viewer left", "ผู้ชมออกไป"),
    ("viewers_1", "1 viewer watching", "กำลังดูอยู่ 1 คน"),
    ("viewers_n", "{n} viewers watching", "กำลังดูอยู่ {n} คน"),
    (
        "net_lost",
        "No internet for sharing",
        "ไม่มีอินเทอร์เน็ตสำหรับการแชร์",
    ),
    (
        "net_lost_body",
        "Viewers see nothing new until it is back. The readings are kept on this phone.",
        "ผู้ชมจะไม่เห็นข้อมูลใหม่จนกว่าจะกลับมา ข้อมูลยังเก็บไว้ในโทรศัพท์เครื่องนี้",
    ),
    ("net_back", "Sharing again", "แชร์ได้อีกครั้ง"),
    (
        "net_back_body",
        "Viewers see the readings again.",
        "ผู้ชมเห็นข้อมูลอีกครั้งแล้ว",
    ),
    ("test_title", "BatRay test", "ทดสอบ BatRay"),
    (
        "test_body",
        "Alerts arrive like this.",
        "การแจ้งเตือนจะมาแบบนี้",
    ),
    ("days_full", "Readings are not kept", "ไม่ได้เก็บข้อมูล"),
    (
        "days_full_body",
        "The phone's storage is full. Watching and alerts go on.",
        "พื้นที่โทรศัพท์เต็ม การเฝ้าดูและการแจ้งเตือนยังทำงานต่อ",
    ),
    ("app", "BatRay", "BatRay"),
];

/// The text of `key` with every {name} of `v` put in; the key itself when there is no such text.
pub fn say(key: &str, lang: &str, v: &serde_json::Value) -> String {
    let Some(w) = WORDS.iter().find(|w| w.0 == key) else {
        return key.into();
    };
    let mut t = String::from(if lang == "th" { w.2 } else { w.1 });
    for (k, x) in v.as_object().into_iter().flatten() {
        t = t.replace(
            &format!("{{{k}}}"),
            &x.as_str().map_or_else(|| x.to_string(), str::to_string),
        );
    }
    t
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn both_languages_have_every_text() {
        let names = |t: &str| {
            t.split('{')
                .skip(1)
                .map(|x| x.split('}').next().unwrap_or("").to_string())
                .collect::<Vec<_>>()
        };
        for (k, en, th) in WORDS {
            assert!(!en.is_empty() && !th.is_empty(), "{k}");
            assert_eq!(names(en), names(th), "{k}");
        }
        assert_eq!(
            say("watching_n", "en", &serde_json::json!({"n": 3})),
            "Watching 3 batteries"
        );
        assert_eq!(say("nope", "th", &serde_json::Value::Null), "nope");
    }
}
