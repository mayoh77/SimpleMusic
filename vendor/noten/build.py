"""Baut homr.zip aus dem PyPI-Paket homr 1.0.0 für den Browser.

  python build.py <Ordner des installierten Pakets homr> homr.zip

Geändert wird nur, was der Browser verlangt: Aufrufe der Modelle sind dort
asynchron ("async"/"await"), und die kleineren Modelldateien werden benutzt.
homr steht unter AGPL-3.0, siehe licenses/homr-LICENSE.txt.
"""

import pathlib
import re
import sys
import zipfile

FILES = """__init__ autocrop bar_line_detection bounding_boxes color_adjust constants debug image_utils
model noise_filtering note_detection number_recognition onnx_providers point_mapping resize
simple_logging staff_detection staff_dewarping staff_parsing staff_parsing_tromr staff_regions
staff_relations system_repair triplet_restoration type_definitions find_peaks circle_of_fifths
segmentation/__init__ segmentation/config segmentation/inference_segnet
transformer/__init__ transformer/configs transformer/decoder_inference transformer/encoder_inference
transformer/staff2score transformer/utils transformer/vocabulary""".split()

ASYNC = {  # Datei: (Funktionen, die async werden; Aufrufe, die ein await brauchen)
    "segmentation/inference_segnet": (
        ["run", "inference", "extract"],
        ["self.model.run_with_iobinding(", " inference("],
    ),
    "transformer/encoder_inference": (["generate"], ["self.encoder.run_with_iobinding("]),
    "transformer/decoder_inference": (["generate"], ["self.net.run_with_iobinding("]),
    "transformer/staff2score": (["predict"], ["self.encoder.generate(", "self.decoder.generate("]),
    "staff_parsing_tromr": (["parse_staff_tromr", "predict_best"], [" predict_best(", " inference.predict("]),
    "number_recognition": (["read", "read_numbers"], ["self.session.run(", "reader.read("]),
    "staff_relations": (
        ["predict", "join_pieces_with_model"],
        ["self.session.run(", "get_model(horizontal_model_path).predict("],
    ),
    "staff_parsing": (["parse_staff_image"], [" parse_staff_tromr(", " read_numbers("]),
}


TILES = """    async def tile(hop: NDArray) -> NDArray:
        if hop.min() > 0 and np.std(cv2.blur(hop[0], (5, 5))) < 6:
            return np.zeros((win_size, win_size), dtype=np.int64)
        session = _segnet_inference.model
        feeds = {"input": hop[None].astype(np.float16)}
        return np.argmax((await session.run(["output"], feeds))[0][0], axis=0)

    hops = [
        extract_patch(image, min(y, h - win_size), min(x, w - win_size), win_size)
        for y in range(0, max(h, win_size), step_size)
        for x in range(0, max(w, win_size), step_size)
    ]
    data = list(await asyncio.gather(*[tile(hop) for hop in hops]))

"""


def patch(name: str, text: str) -> str:
    functions, calls = ASYNC.get(name, ([], []))
    for f in functions:
        text, n = re.subn(rf"^( *)def {f}\(", rf"\1async def {f}(", text, flags=re.M)
        assert n, (name, f)
    lines = text.split("\n")
    for call in calls:
        found = 0
        for i, line in enumerate(lines):
            if call in line and "def " not in line and "import" not in line:
                bare = call.lstrip()
                if line.endswith(")[0]"):
                    lines[i] = line[:-3].replace(bare, f"(await {bare}") + ")[0]"
                else:
                    lines[i] = line.replace(bare, f"await {bare}")
                found += 1
        assert found, (name, call)
    text = "\n".join(lines)
    text = text.replace("from typing_extensions import Self", "from typing import Self")
    if name == "segmentation/inference_segnet":
        text = text.replace("Segnet(use_gpu_inference)", "Segnet(True)")
        text = text.replace("import lzma\n", "")
        # Leere Stellen überspringen und die übrigen Kacheln zugleich rechnen lassen
        start = text.index("    data: list[NDArray] = []\n")
        end = text.index("    eprint(f\"Segnet Inference time")
        text = text[:start] + TILES + text[end:]
        text = "import asyncio\n" + text
    if name == "transformer/encoder_inference":
        text = text.replace("config.filepaths.encoder_path)\n            self.fp16 = False",
                            "config.filepaths.encoder_path_fp16)\n            self.fp16 = True")
    return text


def main() -> None:
    source, target = pathlib.Path(sys.argv[1]), sys.argv[2]
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as z:
        def add(name: str, text: str) -> None:
            z.writestr(zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0)), text, zipfile.ZIP_DEFLATED)

        for name in FILES:
            text = patch(name, (source / f"{name}.py").read_text())
            compile(text, name, "exec")
            add(f"homr/{name}.py", text)
        for f in sorted((source / "transformer").glob("*.json")):
            add(f"homr/transformer/{f.name}", f.read_text())
        for f in sorted((source.parent / "homr-1.0.0.dist-info/licenses").iterdir()):
            add(f"homr/{f.name}", f.read_text())
        for f in ("onnxruntime.py", "noten.py"):
            add(f, (pathlib.Path(__file__).parent / f).read_text())


if __name__ == "__main__":
    main()
