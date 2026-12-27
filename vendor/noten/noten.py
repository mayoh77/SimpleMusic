"""Liest eine Seite Noten als Bild: Notenzeichen mit homr, Text mit PP-OCR.

Ergebnis ist reines JSON; Akkorde, Silben und Wiederholungen ordnet die App zu.
Alle Koordinaten sind Pixel der auf 1920 Pixel Breite gebrachten Seite.
"""

import asyncio
import json
import math
import pathlib

import cv2
import numpy as np
import onnxruntime

from homr import color_adjust, staff_relations
from homr.autocrop import autocrop_with_offset
from homr.bar_line_detection import add_bar_lines_to_staffs, detect_bar_lines, prepare_bar_line_image
from homr.bounding_boxes import create_bounding_ellipses, create_rotated_bounding_boxes
from homr.debug import Debug
from homr.model import InputPredictions
from homr.noise_filtering import filter_predictions
from homr.note_detection import add_notes_to_staffs, combine_noteheads_with_stems
from homr.number_recognition import model_path as number_model
from homr.resize import resize_image
from homr.segmentation.inference_segnet import extract
from homr.staff_detection import (
    break_wide_fragments,
    detect_staff,
    estimate_unit_size_from_clefs,
    make_lines_stronger,
)
from homr.staff_parsing import _clean_up_voice, parse_staff_image
from homr.staff_regions import StaffRegions
from homr.system_repair import repair_systems
from homr.transformer.configs import Config
from homr.transformer.vocabulary import EncodedSymbol

DET = "PP-OCRv6_det_small.onnx"
REC = "PP-OCRv6_rec_small.onnx"
WORD_GAP = 5  # Lücke zwischen Wörtern bei 48 Bildpunkten Zeilenhöhe

pathlib.Path(number_model).parent.mkdir(exist_ok=True)
pathlib.Path(number_model).touch()  # homr prüft nur, ob die Datei da ist


class Page:
    def __init__(self, bgr):
        self.color = bgr
        self.systems = []
        self.image = None


async def find_staffs(bgr) -> Page:
    """Schritt 1: Seite zuschneiden, Notensysteme und Akkoladen finden."""
    bgr, _ = autocrop_with_offset(bgr)
    bgr = resize_image(bgr)
    page = Page(bgr)
    gray = color_adjust.apply_clahe(bgr)
    r = await extract(gray, "seite.png", step_size=320, use_gpu_inference=False, batch_size=1)
    size = (r.staff.shape[1], r.staff.shape[0])
    u8 = lambda a: a.astype(np.uint8)  # noqa: E731
    p = InputPredictions(
        original=cv2.resize(bgr, size), preprocessed=cv2.resize(gray, size), notehead=u8(r.notehead),
        symbols=u8(r.symbols), staff=u8(r.staff), clefs_keys=u8(r.clefs_keys), stems_rest=u8(r.stems_rests),
    )
    debug = Debug(p.original, "seite.png", False)
    p = filter_predictions(p, debug)
    p.staff = make_lines_stronger(p.staff, (1, 2))
    page.image, page.color, page.debug = p.preprocessed, p.original, debug
    heads = create_bounding_ellipses(p.notehead, min_size=(4, 4))
    fragments = break_wide_fragments(
        create_rotated_bounding_boxes(p.staff, skip_merging=True, min_size=(5, 1), max_size=(10000, 100))
    )
    clefs = create_rotated_bounding_boxes(p.clefs_keys, min_size=(20, 40), max_size=(1000, 1000))
    stems = create_rotated_bounding_boxes(p.stems_rest)
    lines = create_rotated_bounding_boxes(
        prepare_bar_line_image(p.stems_rest), skip_merging=True, min_size=(1, 5)
    )
    notes = combine_noteheads_with_stems(heads, stems)
    if notes:
        unit = float(np.median([n.notehead.size[1] for n in notes]))
    else:
        unit = estimate_unit_size_from_clefs(fragments, clefs)
        if unit is None:
            return page
    all_heads = [n.notehead for n in notes]
    all_stems = [n.stem for n in notes if n.stem is not None]
    lines = [
        b for b in lines
        if not b.is_overlapping_with_any(all_heads) and not b.is_overlapping_with_any(all_stems)
    ]
    bars = detect_bar_lines(lines, unit)
    staffs = detect_staff(debug, p.staff, fragments, clefs, bars, p.symbols)
    if not staffs:
        return page
    add_bar_lines_to_staffs(staffs, bars)
    add_notes_to_staffs(staffs, notes, p.symbols, p.notehead)
    page.heads = [(float(h.center[0]), float(h.center[1])) for h in all_heads]
    staffs = await staff_relations.join_pieces_with_model(p, staffs)
    pairs, crops = staff_relations.page_inputs(p, staffs)
    probabilities = await staff_relations.get_model().predict(crops)
    page.systems = repair_systems(debug, staff_relations.group_staffs(staffs, pairs, probabilities))
    return page


def count_staffs(page: Page) -> int:
    return sum(len(s.staffs) for s in page.systems)


async def read_staffs(page: Page, step) -> None:
    """Schritt 2: jedes System in eine Folge von Zeichen übersetzen."""
    config = Config()
    config.use_gpu_inference = False
    regions = StaffRegions(page.systems)
    async def read(i, staff):
        symbols = await parse_staff_image(page.debug, i, staff, page.image, regions, config)
        step()
        return symbols

    # Alle Systeme zugleich anstoßen, die Rechenarbeit verteilt der Browser auf mehrere Kerne
    flat = [staff for system in page.systems for staff in system.staffs]
    found = iter(await asyncio.gather(*[read(i, staff) for i, staff in enumerate(flat)]))
    page.symbols = [[next(found) for _ in system.staffs] for system in page.systems]
    # homr räumt eine Stimme über alle Zeilen der Seite auf (z. B. falsche Triolen)
    same = len({len(row) for row in page.symbols}) == 1
    for voice in range(len(page.symbols[0]) if same else 0):
        joined = []
        for row in page.symbols:
            joined += [*row[voice], EncodedSymbol("newline")]
        parts, part = [], []
        for s in _clean_up_voice(joined):
            if s.rhythm == "newline":
                parts.append(part)
                part = []
            else:
                part.append(s)
        if len(parts) == len(page.symbols):
            for row, part in zip(page.symbols, parts, strict=True):
                row[voice] = part


def _lines(staff):
    """Je fünf Linien ein System: Punkte (x, oberste Linie, unterste Linie)."""
    n = 2 if staff.is_grandstaff else 1
    result = [[] for _ in range(n)]
    for p in staff.grid:
        if len(p.y) == 5 * n:
            for k in range(n):
                result[k].append([round(float(p.x), 1), round(float(p.y[5 * k]), 1), round(float(p.y[5 * k + 4]), 1)])
    return result


def _symbol(s):
    c = s.image_coordinates
    duration = 0.0
    if s.rhythm.startswith(("note", "rest_")) and not s.rhythm.endswith("m"):
        duration = float(s.get_duration().fraction * 4)
    return [s.rhythm, s.pitch, s.lift, s.slur, s.position, duration,
            None if c is None or math.isnan(c[0]) else [round(float(c[0]), 1), round(float(c[1]), 1)]]


# ---------------------------------------------------------------- Texterkennung


async def _run(model, array):
    return (await onnxruntime.BACKEND(model, {"x": array}, []))[0]


async def _text_boxes(bgr):
    """Textzeilen finden (PP-OCR, DB-Verfahren). Liefert achsennahe Rechtecke mit Winkel."""
    h, w = bgr.shape[:2]
    scale = min(1.0, 1472 / w)
    size = (max(32, round(w * scale / 32) * 32), max(32, round(h * scale / 32) * 32))
    x = cv2.resize(bgr, size).astype(np.float32) / 255
    x = ((x - 0.5) / 0.5).transpose(2, 0, 1)[None]
    prob = (await _run(DET, x))[0, 0]
    mask = (prob > 0.3).astype(np.uint8)
    contours, _ = cv2.findContours(mask, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    boxes = []
    for c in contours:
        (cx, cy), (bw, bh), angle = cv2.minAreaRect(c)
        if min(bw, bh) < 3:
            continue
        while angle > 45:
            angle, bw, bh = angle - 90, bh, bw
        while angle < -45:
            angle, bw, bh = angle + 90, bh, bw
        inside = np.zeros_like(mask)
        x0, y0, cw, ch = cv2.boundingRect(c)
        cv2.drawContours(inside, [c], -1, 1, -1)
        if cv2.mean(prob[y0:y0 + ch, x0:x0 + cw], inside[y0:y0 + ch, x0:x0 + cw])[0] < 0.5:
            continue
        grow = bw * bh * 2 / (2 * (bw + bh)) * 2
        fx, fy = w / size[0], h / size[1]
        if bh > bw * 1.8 and bh * fy > 60:
            continue  # senkrechter Text
        boxes.append((cx * fx, cy * fy, (bw + grow) * fx, (bh + grow) * fy, angle))
    return boxes


def _crop(bgr, box):
    cx, cy, w, h, angle = box
    m = cv2.getRotationMatrix2D((cx, cy), angle, 48 / h)
    width = max(8, int(math.ceil(w * 48 / h)))
    m[0, 2] += width / 2 - cx
    m[1, 2] += 24 - cy
    return cv2.warpAffine(bgr, m, (width, 48), flags=cv2.INTER_LINEAR if h < 60 else cv2.INTER_AREA,
                          borderMode=cv2.BORDER_REPLICATE)


async def _recognise(bgr, box, chars):
    """Text einer Zeile und je Zeichen die Lage: [[zeichen, x], …], Sicherheit."""
    crop = _crop(bgr, box)
    pad = max(crop.shape[1], 48)
    x = np.full((48, pad, 3), 255, np.uint8)
    x[:, : crop.shape[1]] = crop
    x = ((x.astype(np.float32) / 255 - 0.5) / 0.5).transpose(2, 0, 1)[None]
    out = (await _run(REC, x))[0]
    best = out.argmax(axis=1)
    result, scores, last = [], [], 0
    per = pad / len(best)
    cx, cy, w, h, angle = box
    for t, k in enumerate(best):
        if k and k != last:
            along = (t + 0.5) * per * h / 48 - w / 2
            result.append([chars[k - 1] if k - 1 < len(chars) else " ",
                           round(cx + along * math.cos(math.radians(angle)), 1)])
            scores.append(float(out[t, k]))
        last = k
    return result, (sum(scores) / len(scores) if scores else 0.0)


def _segments(bgr, box):
    """Teilt eine Zeile an den Lücken ohne Druckerschwärze: [Anfang, Ende, Strich?] in Bildpunkten der Zeile."""
    crop = _crop(bgr, box)
    gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    level, _ = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    ink = gray[5:43] < level
    filled = np.flatnonzero(ink.sum(axis=0) > 0)
    if len(filled) == 0:
        return []
    parts = [[filled[0], filled[0]]]
    for x in filled[1:]:
        if x - parts[-1][1] > WORD_GAP:
            parts.append([x, x])
        parts[-1][1] = x
    result = []
    for a, b in parts:
        rows = np.flatnonzero(ink[:, a:b + 1].sum(axis=1) > 0)
        result.append([int(a), int(b) + 1, bool(rows[-1] - rows[0] < 8 and 4 < b - a < 24 and 12 < rows.mean() < 28)])
    return result


async def _read_line(bgr, box, chars):
    """Eng gesetzte Silben liest das Modell als ein Wort. Dann jedes Stück der Zeile für sich lesen."""
    text, score = await _recognise(bgr, box, chars)
    if score < 0.6 or len(text) < 4:
        return text, score
    parts = _segments(bgr, box)
    words = "".join(c for c, _ in text).split()
    # Ein schmaler Buchstabe wie das I in „In“ gehört zum Nachbarn, wenn die Lücke deutlich kleiner ist als die anderen
    gaps = sorted((b[0] - a[1] for a, b in zip(parts, parts[1:], strict=False)), reverse=True)
    usual = gaps[(len(words) - 1) // 2] if len(words) > 1 and len(gaps) >= len(words) else 0
    merged = parts[:1]
    for a, b, dash in parts[1:]:
        if merged[-1][1] - merged[-1][0] < 11 and a - merged[-1][1] < 0.6 * usual and not dash and not merged[-1][2]:
            merged[-1][1] = b
        else:
            merged.append([a, b, dash])
    parts = merged
    if len(parts) <= len(words):
        return text, score
    cx, cy, w, h, angle = box
    cos, sin = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    joined = []
    end = 0
    for a, b, dash in parts:
        along = (a + b) / 2 * h / 48 - w / 2
        x, y = cx + along * cos, cy + along * sin
        if dash:
            joined += [[" ", round(x, 1)], ["-", round(x, 1)]]
            continue
        part, sure = await _recognise(bgr, (x, y, (b - a + 10) * h / 48, h, angle), chars)
        if not part or sure < 0.5:
            return text, score
        # Ein Apostroph gehört zu dem Wort, in dem er steht
        if joined and not (a - end < 12 and {joined[-1][0], part[0][0]} & set("'’")):
            joined.append([" ", round(x, 1)])
        joined += part
        end = b
    plain = lambda t: "".join(c for c, _ in t if c.isalnum())  # noqa: E731
    # Nur übernehmen, wenn dieselben Buchstaben herauskommen
    if abs(len(plain(joined)) - len(plain(text))) > max(1, len(text) // 15):
        return text, score
    return joined, score


def _flatten(page):
    """Richtet die Seite an den Notenlinien gerade: gewölbtes oder schräg fotografiertes Papier."""
    height, width = page.color.shape[:2]
    columns = np.arange(width)
    curves = []
    for system in page.systems:
        for staff in system.staffs:
            for points in _lines(staff):
                if len(points) > 1:
                    x, top, bottom = np.array(points).T
                    middle = np.interp(columns, x, (top + bottom) / 2)
                    curves.append((float(np.median((top + bottom) / 2)), middle))
    if not curves:
        return page.color
    curves.sort(key=lambda c: c[0])
    level = np.array([c[0] for c in curves])
    shift = np.array([c[1] - c[0] for c in curves])
    rows = np.arange(height)
    map_y = np.stack([rows + np.interp(rows, level, shift[:, x]) for x in columns], axis=1).astype(np.float32)
    map_x = np.repeat(columns[None].astype(np.float32), height, axis=0)
    return cv2.remap(page.color, map_x, map_y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def _parts_above(page, image, boxes):
    """Einzelne Zeichen über den Systemen: Akkordbuchstaben, die der Textfinder übersieht, und Segno/Coda."""
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    ink = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 51, 14)
    letters, marks, lines = [], [], []
    size = float(np.median([(p.y[4] - p.y[0]) / 4 for s in page.systems for p in s.staffs[0].grid]))
    # lange waagerechte Linien über den Systemen: Klammern für 1. und 2. Schluss
    long = cv2.dilate(cv2.morphologyEx(ink, cv2.MORPH_OPEN, np.ones((1, int(6 * size)), np.uint8)), np.ones((5, 3), np.uint8))
    for x, y, w, h, _ in cv2.connectedComponentsWithStats(long, connectivity=8)[2][1:]:
        if h < 1.5 * size:
            lines.append([int(x), round(y + h / 2, 1), int(x + w)])
    for system in page.systems:
        staff = system.staffs[0]
        unit = float(np.median([(p.y[4] - p.y[0]) / 4 for p in staff.grid]))
        xs = np.array([p.x for p in staff.grid])
        top = float(np.median([p.y[0] for p in staff.grid]))
        found = []
        # Nur der Streifen über der obersten Linie, sonst hängt ein Segno am Notenschlüssel fest
        y0, y1 = max(0, int(top - 18 * unit)), max(1, int(top - 0.3 * unit))
        for x, y, w, h, area in cv2.connectedComponentsWithStats(ink[y0:y1], connectivity=8)[2][1:]:
            y += y0
            if not (0.9 * unit < h < 4.2 * unit and 0.25 * unit < w < 4.2 * unit) or area < 0.12 * w * h:
                continue
            cx, cy = x + w / 2, y + h / 2
            if cx < xs[0] - 4 * unit or cx > xs[-1] + unit:
                continue
            above = top - cy
            if not 1.2 * unit < above < 17 * unit:
                continue
            found.append((x, y, w, h))
        for x, y, w, h in found:
            if h > 1.8 * unit and w > 1.2 * unit:
                part = ink[y:y + h, x:x + w]
                bits = cv2.resize(part, (12, 12), interpolation=cv2.INTER_AREA) > 127
                marks.append([int(x), int(y), int(w), int(h), round(unit, 2),
                              "".join("1" if b else "0" for b in bits.flatten())])
        # Buchstaben zu Wörtern, z. B. B + b oder D + m + 7
        words = []
        for x, y, w, h in sorted(found):
            if h > 3 * unit or w > 3 * unit:
                continue
            for word in words:
                if -0.3 * unit < x - word[2] < 0.7 * unit and abs(y + h / 2 - (word[1] + word[3]) / 2) < unit:
                    word[1], word[2], word[3] = min(word[1], y), max(word[2], x + w), max(word[3], y + h)
                    break
            else:
                words.append([x, y, x + w, y + h])
        for x0, y0, x1, y1 in words:
            if x1 - x0 > 9 * unit or y1 - y0 < 1.1 * unit:
                continue
            cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
            inside = [i for i, b in enumerate(boxes) if abs(cx - b[0]) < b[2] / 2 and abs(cy - b[1]) < b[3] / 2]
            if inside and boxes[inside[0]][2] > 9 * unit:
                continue
            pad = 0.45 * (y1 - y0)
            letters.append(((cx, cy, x1 - x0 + 2 * pad, y1 - y0 + pad, 0.0), inside[0] if inside else None))
    return letters, marks, lines


async def read_text(page: Page, chars: str, step) -> None:
    """Schritt 3: Liedtext, Akkorde und Überschriften."""
    chars = chars.split("\n")
    page.words, page.marks, page.lines = [], [], []
    image = _flatten(page)
    boxes = await _text_boxes(image)
    extra = []
    if page.systems:
        extra, page.marks, page.lines = _parts_above(page, image, boxes)
    read = []
    total = len(boxes) + len(extra)
    for n, box in enumerate(boxes):
        read.append([box, *await _read_line(image, box, chars), 0])
        step((n + 1) / total)
    for n, (box, inside) in enumerate(extra):
        # Kurze Wörter über den Noten (Akkorde) werden eng ausgeschnitten sicherer gelesen
        if inside is None or len(read[inside][1]) <= 5:
            text, score = await _recognise(image, box, chars)
            if inside is None:
                read.append([box, text, score, 2])
            elif text and score > read[inside][2] and len(text) >= len(read[inside][1]):
                read[inside] = [box, text, score, 1]
        step((len(boxes) + n + 1) / total)
    for box, text, score, tight in read:
        # Ein Fund ohne Textzeile kann auch ein Vorzeichen oder ein Stück Balken sein
        if text and score > (0.8 if tight == 2 else 0.5):
            page.words.append({"c": text, "p": round(score, 3), "x": round(box[0], 1), "y": round(box[1], 1),
                               "w": round(box[2], 1), "h": round(box[3], 1), "a": round(box[4], 2), "tight": tight})


def result(page: Page) -> str:
    return json.dumps({
        "w": page.color.shape[1], "h": page.color.shape[0],
        "systems": [
            [{"lines": _lines(staff), "bars": [round(float(b.center[0]), 1) for b in staff.symbols
                                               if type(b).__name__ == "BarLine"],
              "symbols": [_symbol(s) for s in symbols]}
             for staff, symbols in zip(system.staffs, row, strict=True)]
            for system, row in zip(page.systems, getattr(page, "symbols", []), strict=False)
        ],
        "heads": [[round(x, 1), round(y, 1)] for x, y in getattr(page, "heads", [])],
        "words": getattr(page, "words", []), "marks": getattr(page, "marks", []), "lines": getattr(page, "lines", []),
    }, ensure_ascii=False)
