"""Build an isolated, editable iPhone source project. No accounts, signing or uploads."""
import argparse
import hashlib
import json
import plistlib
from pathlib import Path
from shutil import copyfile

IOS = Path(__file__).resolve().parent
APPLE = IOS.parent / "apple-web"
COMMON = ("app.js", "book.js", "friends.js", "friends.css", "app.css", "DSH-LICENSE.txt",
          "magua.png", "ferry.png", "launcher-atlas.png", "roleplay-scene.png")
SWIFT = ("Magua.swift", "Shortcuts.swift", "SimulatorAccount.swift")


def project():
    """Create one app target with automatic local signing and an opaque web resource folder."""
    objects = {}

    def add(kind, **properties):
        ref = f"{len(objects)+1:024X}"
        objects[ref] = dict(isa=kind, **properties)
        return ref

    def file(path, kind):
        return add("PBXFileReference", path=path, lastKnownFileType=kind, sourceTree="<group>")

    swift = [file(name, "sourcecode.swift") for name in SWIFT]
    plist = file("Info.plist", "text.plist.xml")
    web = file("web", "folder")
    icons = file("Assets.xcassets", "folder.assetcatalog")
    product = add("PBXFileReference", explicitFileType="wrapper.application", path="Magua.app",
                  includeInIndex="0", sourceTree="BUILT_PRODUCTS_DIR")
    products = add("PBXGroup", name="Products", children=[product], sourceTree="<group>")
    root = add("PBXGroup", children=[*swift, plist, web, icons, products], sourceTree="<group>")

    def phase(name, *refs):
        return add("PBX"+name+"BuildPhase", buildActionMask="2147483647",
                   files=[add("PBXBuildFile", fileRef=r) for r in refs],
                   runOnlyForDeploymentPostprocessing="0")

    def configs(settings):
        items = [add("XCBuildConfiguration", name=name, buildSettings=settings)
                 for name in ("Debug", "Release")]
        return add("XCConfigurationList", buildConfigurations=items,
                   defaultConfigurationIsVisible="0", defaultConfigurationName="Debug")

    app = configs(dict(PRODUCT_NAME="Magua", PRODUCT_BUNDLE_IDENTIFIER="com.maguanovel.mobile.preview2",
                       CODE_SIGN_STYLE="Automatic", INFOPLIST_FILE="Info.plist",
                       GENERATE_INFOPLIST_FILE="NO", ASSETCATALOG_COMPILER_APPICON_NAME="AppIcon",
                       TARGETED_DEVICE_FAMILY="1", SUPPORTS_MACCATALYST="NO",
                       SUPPORTED_PLATFORMS="iphoneos iphonesimulator", SWIFT_VERSION="5.0"))
    target = add("PBXNativeTarget", name="Magua", productName="Magua", productReference=product,
                 productType="com.apple.product-type.application", buildConfigurationList=app,
                 buildPhases=[phase("Sources", *swift), phase("Frameworks"), phase("Resources", web, icons)],
                 buildRules=[], dependencies=[])
    settings = configs(dict(SDKROOT="iphoneos", IPHONEOS_DEPLOYMENT_TARGET="16.0",
                            CLANG_ENABLE_MODULES="YES"))
    ref = add("PBXProject", mainGroup=root, productRefGroup=products, targets=[target],
              buildConfigurationList=settings, compatibilityVersion="Xcode 14.0",
              developmentRegion="zh-Hans", knownRegions=["zh-Hans", "Base"],
              projectDirPath="", projectRoot="", attributes={"TargetAttributes": {
                  target: {"ProvisioningStyle": "Automatic"}}})
    # Xcode's PBX decoder expects string scalars even in XML property lists.
    return dict(archiveVersion="1", classes={}, objectVersion="56", objects=objects, rootObject=ref)


def paired(ui, client, server):
    # Direct prepare_device.py calls must also refuse stale pairs before mkdir.
    files = {"public-ui/"+name: ui/name for name in ("app.js","app.css","friends.js","friends.css")}
    for name in ("docx.js", "fflate-LICENSE.txt"):
        files["public-ui/"+name] = IOS/"public-ui"/name
    files.update({"lab/client.js": client, "lab/server.mjs": server})
    expected = json.loads((IOS/"paired-resources.json").read_text(encoding="utf-8"))
    actual = {key: hashlib.sha256(path.read_bytes().replace(b"\r\n",b"\n")).hexdigest()
              for key, path in files.items()}
    if actual != expected:
        raise ValueError("Mixed iPhone resources. Refresh and verify the page, bridge and service together.")


def prepare(out, ui):
    """Use only public UI resources and the iOS bridge, even with a newer public frontend."""
    service = IOS.parents[1]/"companion/account/server.mjs"
    shadow = IOS/"lab/server.mjs"
    # The iPhone-only Actions branch ships the frozen service under lab.
    # Both layouts require the exact same paired-resources.json digest.
    if not service.exists():
        service = shadow
    if shadow.exists() and shadow.read_bytes() != service.read_bytes():
        raise ValueError("Unexpected iPhone service override")
    paired(ui, IOS/"lab/client.js", service)
    if 'window.maguaPublicTest=true' not in (ui/"app.js").read_text(encoding="utf-8")[:80]:
        raise ValueError("Expected the public client")
    for name, required in {"app.js": ("maguaIPhone", "maguaForeground", "MaguaGuide", "MaguaAccount"),
                           "friends.js": ("enableNatural", "pickCard", "rememberNote", "MaguaAgent",
                                          "cancelReminder", "phoneJournal", "expandDraft", "MaguaGuide")}.items():
        body = (ui/name).read_text(encoding="utf-8")
        if not all(marker in body for marker in required) or any(
                marker in body for marker in ("fixture-only", "maguaLab", "window.MaguaAccount =", "127.0.0.1",
                                               "10.0.2.2", "https://sync.maguanovel.com", "privateAlpha=true")):
            raise ValueError(f"Unexpected build or incomplete iPhone features in {name}")
    out.mkdir(parents=True, exist_ok=False)
    (out/"web").mkdir()
    for name in COMMON:
        source = ui if name in {"app.js", "app.css", "friends.js", "friends.css"} else APPLE
        copyfile(source/name, out/"web"/name)
    copyfile(APPLE/"bridge.js", out/"web/bridge.js")
    copyfile(IOS/"iphone.js", out/"web/iphone.js")
    for name in ("docx.js","fflate-LICENSE.txt"):
        copyfile(IOS/"public-ui"/name, out/"web"/name)
    (out/"lab").mkdir()
    for name in ("client.js", "smoke.js"):
        copyfile(IOS/"lab"/name, out/"lab"/name)
    copyfile(service, out/"lab/server.mjs")
    paired(out/"web", out/"lab/client.js", out/"lab/server.mjs")
    for name, override in (("app.css", "iphone.css"), ("friends.css", "chat.css")):
        with (out/"web"/name).open("ab") as dest:
            dest.write(b"\n" + (IOS/override).read_bytes() + b"\n" + (IOS/"notice.css").read_bytes())
    html = (APPLE/"index.html").read_text(encoding="utf-8")
    anchor = '<script defer src="app.js"></script>'
    if html.count(anchor) != 1:
        raise ValueError("Expected the bundled Apple entry point")
    scripts = '<script defer src="docx.js"></script>\n  <script defer src="iphone.js"></script>\n  '
    (out/"web/index.html").write_bytes(html.replace(anchor,scripts+anchor).encode("utf-8"))
    for name in (*SWIFT, "TESTING-20010.md", "verify-simulator.sh", "smoke.js", "upgrade-smoke.js", "verify-device.sh"):
        copyfile(IOS/name, out/name)
    copyfile(IOS.parents[2]/"LICENSE", out/"LICENSE")
    info = plistlib.loads((IOS/"Info.plist").read_bytes())
    for key in ("CFBundleIconFiles", "UIDeviceFamily", "MinimumOSVersion"):
        info.pop(key, None)
    info.update(CFBundleIdentifier="$(PRODUCT_BUNDLE_IDENTIFIER)", CFBundleExecutable="$(EXECUTABLE_NAME)",
                CFBundleInfoDictionaryVersion="6.0")
    (out/"Info.plist").write_bytes(plistlib.dumps(info))
    catalog = out/"Assets.xcassets"
    icons = catalog/"AppIcon.appiconset"
    icons.mkdir(parents=True)
    copyfile(IOS.parents[1]/"desktop/resources/icon.png", icons/"Icon.png")
    meta = {"info": {"author": "xcode", "version": 1}}
    (catalog/"Contents.json").write_text(json.dumps(meta), encoding="utf-8")
    meta["images"] = [dict(idiom="universal", platform="ios", size="1024x1024", filename="Icon.png")]
    (icons/"Contents.json").write_text(json.dumps(meta), encoding="utf-8")
    xcode = out/"Magua.xcodeproj"
    xcode.mkdir()
    (xcode/"project.pbxproj").write_bytes(plistlib.dumps(project(), sort_keys=False))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="New project folder")
    parser.add_argument("--public-ui", type=Path, default=IOS/"public-ui", help="Optional public mobile UI folder")
    args = parser.parse_args()
    prepare(args.output, args.public_ui)
