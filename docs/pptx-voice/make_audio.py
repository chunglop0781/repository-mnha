#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Sinh giọng Mỹ cho slide "Linking Sounds" rồi NHÚNG mp3 thẳng vào file .pptx.

Chạy ở máy bạn (cần mạng):
    pip install edge-tts
    python make_audio.py --pptx 00_00_de_bai_speakinng_Exercise_1.pptx

Kết quả: thư mục audio/*.mp3 + file 00_00_de_bai_speakinng_Exercise_1_audio.pptx (đã có ppt/audio/*.mp3).
Upload file *_audio.pptx lên web: pptxPlayer sẽ phát mp3 (nút nào thiếu mp3 thì tự đọc bằng giọng trình duyệt).

Hai cách sinh giọng (--engine):
  edge   (mặc định, KHÔNG cần key)  đọc chữ "viết lại theo cách đọc" (say) bằng giọng Neural của Edge, vd. en-US-JennyNeural.
         Lưu ý: thư viện edge-tts (>= 6) CHỈ nhận văn bản + rate/pitch/volume, KHÔNG nhận SSML/IPA.
  azure  (cần key Azure Speech, có gói miễn phí) dùng SSML <phoneme alphabet="ipa" ph="…"> với đúng phiên âm IPA ở bảng CLIPS.
         Đặt biến môi trường AZURE_SPEECH_KEY và AZURE_SPEECH_REGION (vd. southeastasia).

Chỉ nhúng lại, không sinh lại:  python make_audio.py --pptx x.pptx --inject-only   (dùng mp3 có sẵn trong audio/)
"""
import argparse, asyncio, os, shutil, sys, urllib.request, zipfile
from xml.sax.saxutils import escape

SLOW = "-35%"   # tốc độ bản "Nghe chậm"
WORD = "-15%"   # tốc độ từ / cụm đơn

# key -> (say = chữ đọc cho edge, ssml = các đoạn cho azure [chuỗi hoặc (ipa, chữ)], rate)
CLIPS = {
    "intro": ("Let's practice linking sounds together.", ["Let's practice linking sounds together."], "-5%"),
    # từ khó (slide 3)
    "w_stepfather":      ("stepfather",        [("ˈstɛpˌfɑðɚ", "stepfather")], WORD),
    "w_half_sister":     ("half-sister",       [("ˈhæf ˌsɪstɚ", "half-sister")], WORD),
    "w_brother_in_law":  ("bruhthuh rin law",  [("ˈbrʌðɚɹɪn ˌlɔ", "brother-in-law")], WORD),
    "w_stepson":         ("stepson",           [("ˈstɛpsʌn", "stepson")], WORD),
    "w_mother_in_law":   ("muhthuh rin law",   [("ˈmʌðɚɹɪn ˌlɔ", "mother-in-law")], WORD),
    # cụm nối âm
    "p_stepfather_is":   ("stepfahthuh riz",   [("ˈstɛpˌfɑðɚɹɪz", "stepfather is")], WORD),
    "p_did_you":         ("Didja",             [("ˈdɪdʒə", "did you")], WORD),
    "p_go_away":         ("gow uh way",        [("ˈɡoʊwəˈweɪ", "go away")], WORD),
    "p_look_at":         ("loo kat",           [("ˈlʊˌkæt", "look at")], WORD),
    "p_sister_over":     ("sistuh rover",      [("ˈsɪstɚɹoʊvɚ", "sister over")], WORD),
    "p_this_is":         ("thi siz",           [("ˈðɪsɪz", "this is")], WORD),
    "p_brother_in":      ("bruhthuh rin",      [("ˈbrʌðɚɹɪn", "brother in")], WORD),
    "p_read_aloud":      ("ree duh loud",      [("ˈɹiːdəˈlaʊd", "read aloud")], WORD),
    "p_call_your":       ("caw lyer",          [("ˈkɔljɚ", "call your")], WORD),
    "p_mother_in":       ("muhthuh rin",       [("ˈmʌðɚɹɪn", "mother in")], WORD),
}
SENT = {
    "s1": ("My stepfahthuh riz cooking dinner now.",
           ["My ", ("ˈstɛpˌfɑðɚɹɪz", "stepfather is"), " cooking dinner now."]),
    "s2": ("Loo kat my half sistuh rover there.",
           [("ˈlʊˌkæt", "Look at"), " my half-", ("ˈsɪstɚɹoʊvɚ", "sister over"), " there."]),
    "s3": ("Thi siz my bruhthuh rin law.",
           [("ˈðɪsɪz", "This is"), " my ", ("ˈbrʌðɚɹɪn", "brother in"), "-law."]),
    "s4": ("Ree duh loud to your stepson, please.",
           [("ˈɹiːdəˈlaʊd", "Read aloud"), " to your stepson, please."]),
    "s5": ("Didja caw lyer muhthuh rin law yesterday?",
           [("ˈdɪdʒə", "Did you"), " ", ("ˈkɔljɚ", "call your"), " ", ("ˈmʌðɚɹɪn", "mother in"), "-law yesterday?"]),
}
for k, (say, parts) in SENT.items():
    CLIPS[k] = (say, parts, "-5%")
    CLIPS[k + "_slow"] = (say, parts, SLOW)


def ssml_for(parts, voice, rate):
    body = ""
    for p in parts:
        if isinstance(p, tuple):
            body += '<phoneme alphabet="ipa" ph="%s">%s</phoneme>' % (escape(p[0]), escape(p[1]))
        else:
            body += escape(p)
    return ("<speak version='1.0' xml:lang='en-US' xmlns='http://www.w3.org/2001/10/synthesis'>"
            "<voice name='%s'><prosody rate='%s'>%s</prosody></voice></speak>" % (voice, rate, body))


async def gen_edge(todo, outdir, voice):
    try:
        import edge_tts
    except ImportError:
        sys.exit("Thiếu edge-tts:  pip install edge-tts")
    for key in todo:
        say, _, rate = CLIPS[key]
        path = os.path.join(outdir, key + ".mp3")
        await edge_tts.Communicate(say, voice, rate=rate).save(path)
        print("  ✓", key, "-", say)


def gen_azure(todo, outdir, voice):
    k, r = os.environ.get("AZURE_SPEECH_KEY"), os.environ.get("AZURE_SPEECH_REGION")
    if not k or not r:
        sys.exit("Thiếu AZURE_SPEECH_KEY / AZURE_SPEECH_REGION")
    url = "https://%s.tts.speech.microsoft.com/cognitiveservices/v1" % r
    for key in todo:
        _, parts, rate = CLIPS[key]
        req = urllib.request.Request(url, data=ssml_for(parts, voice, rate).encode("utf-8"), headers={
            "Ocp-Apim-Subscription-Key": k, "Content-Type": "application/ssml+xml",
            "X-Microsoft-OutputFormat": "audio-24khz-96kbitrate-mono-mp3", "User-Agent": "linking-sounds"})
        with urllib.request.urlopen(req, timeout=60) as resp, open(os.path.join(outdir, key + ".mp3"), "wb") as f:
            f.write(resp.read())
        print("  ✓", key)


def inject(src, dst, outdir):
    """Chép pptx -> pptx mới, thêm ppt/audio/<key>.mp3, khai báo đuôi mp3 trong [Content_Types].xml
    và nối mỗi slide với các mp3 nó dùng (relationship loại audio) để gói pptx không có tệp mồ côi."""
    import html, re
    names = {k + ".mp3" for k in CLIPS}
    have = {n for n in names if os.path.isfile(os.path.join(outdir, n))}
    missing = sorted(names - have)
    with zipfile.ZipFile(src) as zi:
        refs = {}                                          # số slide -> {tên mp3 dùng trên slide đó}
        for item in zi.infolist():
            m = re.fullmatch(r"ppt/slides/slide(\d+)\.xml", item.filename)
            if m:
                x = html.unescape(zi.read(item.filename).decode("utf8"))
                refs[m.group(1)] = {n for n in re.findall(r'"mp3":"audio/([^"]+\.mp3)"', x) if n in have}
    with zipfile.ZipFile(src) as zi, zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as zo:
        for item in zi.infolist():
            data = zi.read(item.filename)
            if item.filename.startswith("ppt/audio/"):
                continue                                  # bản cũ -> thay bằng bản mới
            if item.filename == "[Content_Types].xml" and b'Extension="mp3"' not in data:
                data = data.replace(b"<Default ", b'<Default Extension="mp3" ContentType="audio/mpeg"/><Default ', 1)
            m = re.fullmatch(r"ppt/slides/_rels/slide(\d+)\.xml\.rels", item.filename)
            if m:
                x = re.sub(r'<Relationship Id="rIdAud\d+"[^>]*/>', "", data.decode("utf8"))
                add = "".join('<Relationship Id="rIdAud%d" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/audio" Target="../audio/%s"/>' % (i + 1, n)
                              for i, n in enumerate(sorted(refs.get(m.group(1), ()))))
                data = x.replace("</Relationships>", add + "</Relationships>").encode("utf8")
            zo.writestr(item, data)
        for n in sorted(have):
            zo.write(os.path.join(outdir, n), "ppt/audio/" + n)
    print("Đã nhúng %d/%d mp3 -> %s" % (len(have), len(names), dst))
    if missing:
        print("Còn thiếu (nút đó sẽ đọc bằng giọng trình duyệt):", ", ".join(missing))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--pptx", required=True)
    ap.add_argument("--out")
    ap.add_argument("--dir", default="audio")
    ap.add_argument("--engine", choices=["edge", "azure"], default="edge")
    ap.add_argument("--voice", default="en-US-JennyNeural")
    ap.add_argument("--force", action="store_true", help="sinh lại cả mp3 đã có")
    ap.add_argument("--inject-only", action="store_true")
    a = ap.parse_args()
    os.makedirs(a.dir, exist_ok=True)
    if not a.inject_only:
        todo = [k for k in CLIPS if a.force or not os.path.isfile(os.path.join(a.dir, k + ".mp3"))]
        print("Sinh %d/%d đoạn bằng %s (%s)…" % (len(todo), len(CLIPS), a.engine, a.voice))
        if a.engine == "edge":
            asyncio.run(gen_edge(todo, a.dir, a.voice))
        else:
            gen_azure(todo, a.dir, a.voice)
    out = a.out or os.path.splitext(a.pptx)[0] + "_audio.pptx"
    inject(a.pptx, out, a.dir)


if __name__ == "__main__":
    main()
