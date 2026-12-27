"""Ersatz für das Paket onnxruntime: reicht die Aufrufe von homr an onnxruntime-web weiter.

Der Browser rechnet asynchron, deshalb sind die run-Funktionen hier Coroutinen
(die passenden "await" setzt build.py in homr ein). BACKEND setzt der Aufrufer:
async (modell, {name: Array oder Handle}, [ausgaben]) -> [Array oder Handle].
"""

import os

BACKEND = None


def get_available_providers():
    return ["CPUExecutionProvider"]


class OrtValue:
    def __init__(self, value):
        self.value = value

    @staticmethod
    def ortvalue_from_numpy(array, *_):
        return OrtValue(array)

    def numpy(self):
        return self.value


class IOBinding:
    def __init__(self):
        self.feeds = {}
        self.wanted = []
        self.outputs = []

    def bind_cpu_input(self, name, array):
        self.feeds[name] = array

    def bind_ortvalue_input(self, name, value):
        self.feeds[name] = value.value if isinstance(value, OrtValue) else value

    def bind_output(self, name, *_):
        if name not in self.wanted:
            self.wanted.append(name)

    def get_outputs(self):
        return self.outputs


class InferenceSession:
    def __init__(self, path, *_, **__):
        self.name = os.path.basename(path)

    def get_providers(self):
        return get_available_providers()

    def io_binding(self):
        return IOBinding()

    async def run(self, wanted, feeds):
        return await BACKEND(self.name, feeds, wanted or [])

    async def run_with_iobinding(self, iobinding):
        result = await BACKEND(self.name, iobinding.feeds, iobinding.wanted)
        iobinding.outputs = [OrtValue(r) for r in result]
