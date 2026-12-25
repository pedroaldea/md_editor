"""Pack a local Kaikki Spanish Wiktionary dump for MD Reader. See mobile-reader/README.md."""
import gzip
import json
import re
import sys
import unicodedata
import zipfile
from pathlib import Path

output = Path(__file__).resolve().parents[1] / "mobile-reader/app/es.zip"
word_pattern = re.compile("[a-záéíóúüñ]{1,60}")
fold = str.maketrans("áéíóúü", "aeiouu")
definitions = {}
forms = {}


def word(text):
    return unicodedata.normalize("NFC", text.lower())


with gzip.open(sys.argv[1], "rt", encoding="utf-8") as source:
    for line in source:
        entry = json.loads(line)
        key = word(entry["word"])
        if entry.get("lang_code") != "es" or not word_pattern.fullmatch(key):
            continue
        if entry["pos"] in ("name", "abbrev", "character"):
            continue
        for sense in entry.get("senses", []):
            if sense.get("form_of"):
                forms.setdefault(key, word(sense["form_of"][0]["word"]))
                continue
            glosses = sense.get("glosses")
            if not glosses:
                continue
            gloss = " ".join(glosses[-1].split())
            if not gloss or len(gloss) > 700:
                continue
            items = definitions.setdefault(key, [])
            item = [entry.get("pos_title") or "", gloss]
            if item not in items and len(items) < 5:
                items.append(item)

# Keep the accents for display and exact lookup, with a folded index for typing.
index = {}
for key, senses in definitions.items():
    index.setdefault(key.translate(fold), []).append([key, senses])
count = 0
for key, base in forms.items():
    if base in definitions and key not in definitions:
        index.setdefault(key.translate(fold), []).append([key, base])
        count += 1

# The first key of each sorted block doubles as its ZIP directory entry.
# Only the requested block needs to be inflated on the phone.
keys = sorted(index)
with zipfile.ZipFile(output, "w") as archive:
    for start in range(0, len(keys), 2048):
        chunk = {k: index[k] for k in keys[start:start + 2048]}
        info = zipfile.ZipInfo(keys[start])
        archive.writestr(info, json.dumps(chunk, ensure_ascii=False, separators=(",", ":")),
                         compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    archive.comment = (b"Adapted from Spanish Wiktionary contributors via Kaikki.org, Wiktextract. "
                       b"https://es.wiktionary.org/ (2026-12-01). Definitions and forms selected, "
                       b"normalized and indexed. CC BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/")
print(len(definitions), "headwords,", count, "inflected forms,", output.stat().st_size, "bytes")
