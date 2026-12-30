"""The copies of Herdr's tab bar and sidebar with our parts added, for install.sh. install.ps1 does the same itself.

  copies.py ready HOME NAME    whether our parts fit into this Herdr's NAME (exit code)
  copies.py finish HOME NAME   makes NAME-herdr-files of NAME-herdr-files-new, a fresh copy by Herdr
  copies.py keep HOME NAME     leaves the copy as it is, though Herdr has another NAME now
  copies.py stale HOME         whether Herdr has other files than those the copies were made of (exit code)
  copies.py layout FILE BAR SIDE   puts the copies into a layout, or Herdr's own where BAR or SIDE is empty

copies.json tells what is changed and added, and herdr-files.json in a copy what it was made of.
"""
import hashlib, json, os, shutil, sys, tempfile, time

HERE = os.path.dirname(os.path.abspath(__file__))
NOTE = "herdr-files.json"
COPIES = json.load(open(os.path.join(HERE, "copies.json"), encoding="utf-8"))


def read(path):
    with open(path, encoding="utf-8", newline="") as f: return f.read()


def save(path, data):
    # A sibling file, then a rename: Herdr reloads on save and must not see half a file.
    fd, new = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".herdr-files-")
    with open(fd, "wb") as f: f.write(data)
    os.chmod(new, 0o644)
    os.replace(new, path)


def changed(path, parts):
    """The code of a file with our parts added, or None if they don't fit."""
    try: code = read(path)
    except OSError: return None
    for part in parts:
        for change in json.loads(read(os.path.join(HERE, part + ".json"))):
            if code.count(change["old"]) != 1: return None
            code = code.replace(change["old"], change["new"])
    return code


def lengths(folder):
    # As JavaScript counts, which compares them.
    return {f: len(read(os.path.join(folder, f)).encode("utf-16-le")) // 2 for f in sorted(os.listdir(folder)) if f.endswith(".js")}


def digest(path):
    with open(path, "rb") as f: return hashlib.sha256(f.read()).hexdigest()


def note_of(copy):
    try: return json.loads(read(os.path.join(copy, NOTE)))
    except (OSError, ValueError): return None


def files(folder):
    # Herdr itself puts the .d.ts and jsconfig.json into every mod, and changes them with its updates.
    return sorted(f for f in os.listdir(folder) if os.path.isfile(os.path.join(folder, f)) and f not in (NOTE, "jsconfig.json") and not f.endswith(".d.ts") and not f.startswith(".herdr-files-"))


def back_up(home, path):
    folder = os.path.join(home, "herdr-files-backup")
    os.makedirs(folder, exist_ok=True)
    to = os.path.join(folder, time.strftime("%Y%m%d-%H%M%S-") + os.path.basename(path))
    (shutil.copytree if os.path.isdir(path) else shutil.copy2)(path, to)
    return to


def ready(home, name):
    source = os.path.join(home, "mods", name)
    return all(changed(os.path.join(source, f), parts) is not None for f, parts in COPIES[name]["change"].items())


def add_ours(name, folder):
    for path in COPIES[name]["add"]:
        with open(os.path.join(HERE, "..", "mods", path), "rb") as f: save(os.path.join(folder, os.path.basename(path)), f.read())


def keep(home, name):
    copy = os.path.join(home, "mods", name + "-herdr-files")
    add_ours(name, copy)
    note = note_of(copy) or {}
    source = os.path.join(home, "mods", name)
    note["source"] = lengths(source) if os.path.isdir(source) else {}
    save(os.path.join(copy, NOTE), json.dumps(note, indent=1).encode())


def finish(home, name):
    copy = os.path.join(home, "mods", name + "-herdr-files")
    new = copy + "-new"
    for f, parts in COPIES[name]["change"].items():
        code = changed(os.path.join(new, f), parts)
        if code is None: sys.exit("herdr-files: cannot change " + os.path.join(new, f))
        save(os.path.join(new, f), code.encode())
    # Herdr has written the copy's name into it.
    for f in files(new):
        with open(os.path.join(new, f), "rb") as old: data = old.read()
        now = data.replace((name + "-herdr-files-new").encode(), (name + "-herdr-files").encode())
        if now != data: save(os.path.join(new, f), now)
    made = {f: digest(os.path.join(new, f)) for f in files(new)}
    add_ours(name, new)
    note = {"source": lengths(os.path.join(home, "mods", name)), "made": made}
    save(os.path.join(new, NOTE), json.dumps(note, indent=1).encode())

    if os.path.isdir(copy):
        old = note_of(copy)
        if old and "made" in old:
            if any(not os.path.isfile(os.path.join(copy, f)) or digest(os.path.join(copy, f)) != d for f, d in old["made"].items()):
                print(f"You changed {copy}, so it stays as it is. For a new one, uninstall and install again.")
                keep(home, name)
                shutil.rmtree(new)
                return
        # Made before there were notes, or not finished: it can't be told whether somebody changed it.
        elif any(f != "mod.json" and (not os.path.isfile(os.path.join(copy, f)) or digest(os.path.join(copy, f)) != d) for f, d in made.items()):
            print(f"Made {copy} anew. The one before is in {back_up(home, copy)}")
        # What the others import first, and the note last: without it a run cut short here is not taken for somebody's change.
        if os.path.exists(os.path.join(copy, NOTE)): os.remove(os.path.join(copy, NOTE))
        for f in sorted(files(new), key=lambda f: (f == "main.js", f in made, f)) + [NOTE]:
            with open(os.path.join(new, f), "rb") as data: data = data.read()
            to = os.path.join(copy, f)
            if not os.path.isfile(to) or open(to, "rb").read() != data: save(to, data)
        for f in files(copy):
            if not os.path.isfile(os.path.join(new, f)): os.remove(os.path.join(copy, f))
        shutil.rmtree(new)
    else:
        os.rename(new, copy)


def stale(home):
    for name in COPIES:
        note, source = note_of(os.path.join(home, "mods", name + "-herdr-files")), os.path.join(home, "mods", name)
        for f, length in ((note or {}).get("source") or {}).items():
            try:
                if len(read(os.path.join(source, f)).encode("utf-16-le")) // 2 != length: return True
            except OSError: return True
    return False


def layout(path, bar, side):
    tree = json.loads(read(path))
    if '"file-transfer-menu"' not in read(path): back_up(os.path.dirname(os.path.dirname(os.path.abspath(path))), path)
    found = 0
    # Those that can be docked, beside Herdr's Files and Changes in the right panel.
    tools = [{"id": name, "type": "block", "content": {"mod": name, "props": {"docked": True}}} for name in ("file-transfer", "herdr-files-disk", "herdr-files-agents", "herdr-files-drawer")]

    def walk(node):
        nonlocal found
        if isinstance(node, dict):
            props = node.get("props") if isinstance(node.get("props"), dict) else {}
            if node.get("mod") in ("sheet-tabs", "sheet-tabs-herdr-files"):
                node["mod"] = "sheet-tabs-herdr-files" if bar else "sheet-tabs"
                found += 1
            # Only the list of spaces, which is what it shows if not told: the sidebar's other parts stay Herdr's own.
            elif node.get("mod") in ("sheet-side", "sheet-side-herdr-files") and (props.get("part") or "spaces") == "spaces":
                node["mod"] = "sheet-side-herdr-files" if side else "sheet-side"
            if node.get("id") == "panel-body" and node.get("type") == "stack" and isinstance(node.get("children"), list):
                there = [child.get("id") for child in node["children"] if isinstance(child, dict)]
                node["children"] += [tool for tool in tools if tool["id"] not in there]
            for value in node.values(): walk(value)
        elif isinstance(node, list):
            for value in node: walk(value)
    walk(tree)
    tree["terminal_menu"] = "file-transfer-menu"
    save(path, (json.dumps(tree, indent=2, ensure_ascii=False) + "\n").encode())
    if not found: print("Your layout does not use Herdr's standard tab bar, so there is no button. Use the right-click menu or the command palette.")


if __name__ == "__main__":
    what, *rest = sys.argv[1:]
    sys.exit({"ready": lambda: 0 if ready(*rest) else 1, "stale": lambda: 0 if stale(*rest) else 1,
              "finish": lambda: finish(*rest), "keep": lambda: keep(*rest), "layout": lambda: layout(*rest)}[what]())
