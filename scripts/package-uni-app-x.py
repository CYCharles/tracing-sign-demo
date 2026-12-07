"""Package the paid uni-app x release and its self-contained demo."""

import json
from pathlib import Path, PurePosixPath
from zipfile import ZIP_DEFLATED, ZipFile


ROOT = Path(__file__).resolve().parents[1]
PLUGIN_ID = "tracing-sign"
PLUGIN_PREFIX = Path("uni_modules") / PLUGIN_ID
PLUGIN = ROOT / PLUGIN_PREFIX
OUTPUT = ROOT / "unpackage" / "uni-app-x-release"

MAIN = """import App from './App.uvue'
import { createSSRApp } from 'vue'

export function createApp() {
  const app = createSSRApp(App)
  return { app }
}
"""

HTML = """<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>描红签名示例</title>
  <!--preload-links-->
  <!--app-context-->
</head>
<body>
  <div id="app"><!--app-html--></div>
  <script type="module" src="/main.uts"></script>
</body>
</html>
"""


def read_json(file):
    return json.loads(file.read_text(encoding="utf-8"))


def json_text(data):
    return json.dumps(data, ensure_ascii=False, indent=2) + "\n"


def plugin_files(guide):
    source_types = {".vue", ".uvue", ".js", ".ts", ".uts"}
    paths = [PLUGIN / "index.uts"]
    for directory in ("components", "js_sdk"):
        paths.extend(
            file for file in (PLUGIN / directory).rglob("*")
            if file.is_file() and file.suffix in source_types
        )

    metadata = read_json(PLUGIN / "package.json")
    metadata["description"] = "uni-app x 描红签名组件，支持整名描红、长姓名逐字描红、自由手写和 PNG 导出。"
    metadata["keywords"] = ["签名", "手写签名", "描红", "米字格", "画布"]
    metadata["engines"] = {"HBuilderX": "^5.38.0", "uni-app-x": "^5.38.0"}
    metadata["dcloudext"]["sale"] = {
        "regular": {"price": "10.00"},
        "sourcecode": {"price": "50.00"},
    }
    metadata["dcloudext"]["widescreen"] = "y"
    metadata["uni_modules"]["platforms"]["client"] = {
        "uni-app-x": {"web": {"chrome": "y"}, "mp": {"weixin": "y"}},
    }
    encrypted = sorted(file.relative_to(PLUGIN).as_posix() for file in paths)
    metadata["uni_modules"]["encrypt"] = encrypted

    files = {name: (PLUGIN / name).read_bytes() for name in encrypted}
    files["package.json"] = json_text(metadata)
    files["readme.md"] = guide
    files["changelog.md"] = (PLUGIN / "changelog.md").read_bytes()
    return files


def demo_files():
    manifest = read_json(ROOT / "manifest.json")
    manifest["uni-app-x"] = {}
    manifest["web"] = manifest.pop("h5")
    manifest.pop("vueVersion")

    files = {
        "manifest.json": json_text(manifest),
        "pages.json": (ROOT / "pages.json").read_bytes(),
        "main.uts": MAIN,
        "index.html": HTML,
        "README.md": (
            "# 描红签名 uni-app x 示例\n\n"
            "使用 HBuilderX 5.38 或以上版本打开，运行到浏览器或微信开发者工具。"
            "微信真机预览需要在 manifest.json 填写自己的小程序 AppID。\n"
        ),
        "tsconfig.json": json_text({
            "compilerOptions": {
                "target": "ESNext", "module": "ESNext",
                "moduleResolution": "bundler", "allowJs": True, "skipLibCheck": True,
            },
            "include": ["**/*.uts", "**/*.uvue", "**/*.vue", "**/*.js"],
            "exclude": ["node_modules", "unpackage"],
        }),
    }
    for name in ("App.vue", "pages/index/index.vue", "pages/sign/sign.vue"):
        files[str(Path(name).with_suffix(".uvue").as_posix())] = (
            (ROOT / name).read_text(encoding="utf-8")
            .replace("<script>", '<script lang="js">', 1)
        )
    return files


def write_archive(file, entries):
    folders = {
        folder.as_posix()
        for name in entries
        for folder in PurePosixPath(name).parents
        if folder.parts
    }
    with ZipFile(file, "w", compression=ZIP_DEFLATED) as archive:
        for folder in sorted(folders):
            archive.writestr(folder + "/", b"")
        for name, content in sorted(entries.items()):
            archive.writestr(name, content)
    with ZipFile(file) as archive:
        if archive.testzip() is not None:
            raise RuntimeError(f"Invalid archive: {file.name}")
    print(file)


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    guide = (ROOT / "docs" / "uni-app-x.md").read_text(encoding="utf-8")
    release = plugin_files(guide)
    write_archive(OUTPUT / "tracing-sign.zip", release)
    demo_plugin = {(PLUGIN_PREFIX / name).as_posix(): data for name, data in release.items()}
    write_archive(OUTPUT / "tracing-sign-x-demo.zip", demo_plugin | demo_files())
    (OUTPUT / "readme.md").write_text(guide, encoding="utf-8")


if __name__ == "__main__":
    main()
