"""Downloads the Herdr app and core into a folder, for the tests that need them: `get_herdr.py <folder> [newest]`. Nothing is installed. Prints the two
variables that tell the tests where they are: CANOPY_HC and CANOPY_HERDR.

Without `newest` it is the version below, with its checksum: then a test that fails says something about BranchCanopy, not about a new Herdr.
"""
import hashlib
import io
import json
import platform
import sys
import tarfile
import urllib.request
import zipfile
from pathlib import Path

PINNED = {
    "app": ("0.1.21", {
        "linux-x86_64": "bcd5055b2309268cdd9e7fa4b6ddfa3e3abc5c6ffb133dcbe61cea44a4a51d35", "linux-aarch64": "cf5f607729cbd2a67142ceeadfb0806cef07c7367e4e87dc3800e53efb8bbfa2",
        "macos-aarch64": "059211c15036c5c71ae5c8dd6b7f628c787d60cfd1d189314f50c88d6a2345dc", "windows-x86_64": "f3aa46d831b820315c5df0a07be39cbe7e88adbc0c5fbd648ab3c357806621f1"}),
    "core": ("0.1.23", {
        "linux-x86_64": "c2779a183d8dae5183e08a3492b7fcb24e95d5da26386428365a884a9c02066d", "linux-aarch64": "7ea2d4a3ed1d5b8b93331f72666aabf6e219dc73c1791a84ab4ff4a6ef93483d",
        "macos-aarch64": "42627cb9328d181b80aaa82f64e4f404fd7df12f9f8c723269d7208d5ea76d09", "macos-x86_64": "e0fb56a1ed6209bfff082ad78344e2b5847fbe3122db55df355d5bbb4c2a8e33",
        "windows-x86_64": "453e31fdb4827b087ae0e8e596e73882fe66be0d6c9e9d27afe4a90f8b31d723"}),
}
PROGRAMS = {"app": ("CANOPY_HERDR", ("herdr-app/herdr-app", "herdr-app/herdr-app.exe", "Herdr.app/Contents/MacOS/Herdr")), "core": ("CANOPY_HC", ("herdr-core", "herdr-core.exe"))}


def fetch(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "tests"}), timeout=120) as r:
        return r.read()


def target():
    machine = {"amd64": "x86_64", "x86_64": "x86_64", "arm64": "aarch64", "aarch64": "aarch64"}[platform.machine().lower()]
    return f"{ {'Darwin': 'macos', 'Linux': 'linux', 'Windows': 'windows'}[platform.system()] }-{machine}"


def get(part, folder, newest):
    here = target()
    if newest:
        about = json.loads(fetch(f"https://releases.herdr.dev/{part}/latest.json"))
        version, url, wanted = about["version"], about["targets"][here]["url"], about["targets"][here]["sha256"]
    else:
        version, sums = PINNED[part]
        wanted, end = sums[here], "zip" if (part, here) == ("core", "windows-x86_64") else "tar.gz"
        url = f"https://releases.herdr.dev/{part}/{version}/herdr-{part}-{here}.{end}"
    data = fetch(url)
    if hashlib.sha256(data).hexdigest() != wanted:
        raise SystemExit(f"{url} isn't the file it should be")
    folder.mkdir(parents=True, exist_ok=True)
    if url.endswith(".zip"):
        zipfile.ZipFile(io.BytesIO(data)).extractall(folder)
    else:
        with tarfile.open(fileobj=io.BytesIO(data)) as tar:
            tar.extractall(folder, **({"filter": "tar"} if hasattr(tarfile, "tar_filter") else {}))
    name, places = PROGRAMS[part]
    print(f"{name}={next(folder / p for p in places if (folder / p).is_file())}")
    print(f"Herdr {part} {version}", file=sys.stderr)


if __name__ == "__main__":
    for part in PINNED:
        get(part, Path(sys.argv[1]).resolve() / part, "newest" in sys.argv[2:])
