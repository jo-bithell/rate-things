#!/usr/bin/env python3
"""Removes every tag except one from the entities in one topic.

  python3 clean-topic-tags.py preview dev|prod     Saves a backup and shows what would change. Changes nothing.
  python3 clean-topic-tags.py apply BACKUP_FILE    Makes exactly the changes that preview showed, after asking.
  python3 clean-topic-tags.py restore BACKUP_FILE  Puts the tags in the backup back, after asking.

Options for preview: --topic NAME (default Shopping), --keep TAG (default staple), and
--topic-id ID to choose when several topics share the name.

Entities that have the kept tag keep it. The others end up with no tags. Nothing gains a tag.
Only the tags field is written, so names, ratings, lists and "last updated" order stay as they are.
An entity that was edited after the preview is skipped and reported, never overwritten.

Needs only Python and a signed-in Azure CLI, so it runs in Cloud Shell from Bash or PowerShell.
The database key is held in memory and never printed or saved.
"""
import argparse
import base64
import hashlib
import hmac
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from email.utils import formatdate

DATABASE = "ratethings"


def stop(message):
    sys.exit(f"Stopped: {message}")


def az(*args):
    result = subprocess.run(["az", *args, "-o", "json"], stdout=subprocess.PIPE, text=True)
    if result.returncode != 0:
        stop("the Azure CLI command above failed. Nothing was changed.")
    return json.loads(result.stdout)


class CosmosError(Exception):
    def __init__(self, status, detail):
        super().__init__(f"the database answered {status}: {detail[:300]}")
        self.status = status


class Cosmos:
    def __init__(self, env):
        group = f"ratethings-{env}-rg"
        accounts = az("cosmosdb", "list", "-g", group, "--query", "[].{name:name, endpoint:documentEndpoint}")
        if len(accounts) != 1:
            stop(f"expected one database account in {group} but found {len(accounts)}.")
        self.endpoint = accounts[0]["endpoint"].rstrip("/")
        keys = az("cosmosdb", "keys", "list", "-g", group, "-n", accounts[0]["name"], "--query", "primaryMasterKey")
        self.key = base64.b64decode(keys)

    def send(self, method, container, doc_id=None, body=None, headers=None):
        parent = f"dbs/{DATABASE}/colls/{container}"
        link = f"{parent}/docs/{doc_id}" if doc_id else parent
        path = f"{parent}/docs" + (f"/{urllib.parse.quote(doc_id, safe='')}" if doc_id else "")
        for attempt in range(6):
            date = formatdate(usegmt=True).lower()
            text = f"{method.lower()}\ndocs\n{link}\n{date}\n\n"
            signature = base64.b64encode(hmac.new(self.key, text.encode(), hashlib.sha256).digest()).decode()
            request = urllib.request.Request(
                f"{self.endpoint}/{path}",
                data=json.dumps(body).encode(),
                method=method,
                headers={
                    "authorization": urllib.parse.quote(f"type=master&ver=1.0&sig={signature}", safe=""),
                    "x-ms-date": date,
                    "x-ms-version": "2020-07-15",
                    **(headers or {}),
                },
            )
            try:
                with urllib.request.urlopen(request, timeout=60) as response:
                    return json.loads(response.read() or b"{}"), response.headers
            except urllib.error.HTTPError as error:
                detail = error.read().decode(errors="replace")
                if error.code != 429 or attempt == 5:
                    raise CosmosError(error.code, detail) from None
                time.sleep(float(error.headers.get("x-ms-retry-after-ms", 1000)) / 1000 + 0.1)

    def query(self, container, sql, parameters=(), partition=None):
        headers = {"Content-Type": "application/query+json", "x-ms-documentdb-isquery": "True", "x-ms-max-item-count": "100"}
        if partition is None:
            headers["x-ms-documentdb-query-enablecrosspartition"] = "True"
        else:
            headers["x-ms-documentdb-partitionkey"] = json.dumps([partition])
        found = []
        while True:
            page, answer = self.send("POST", container, body={"query": sql, "parameters": list(parameters)}, headers=headers)
            found += page["Documents"]
            if not answer.get("x-ms-continuation"):
                return found
            headers["x-ms-continuation"] = answer["x-ms-continuation"]

    def entities(self, topic_id):
        return self.query("entities", "SELECT * FROM c WHERE c.topicId = @id", [{"name": "@id", "value": topic_id}], topic_id)

    def set_tags(self, entity, tags):
        """Writes only the tags, and only if the entity is still the version we read."""
        self.send(
            "PATCH", "entities", entity["id"],
            {"operations": [{"op": "set", "path": "/tags", "value": tags}]},
            {
                "Content-Type": "application/json-patch+json",
                "x-ms-documentdb-partitionkey": json.dumps([entity["topicId"]]),
                "If-Match": entity["_etag"],
            },
        )


def same(a, b):
    return a.strip().lower() == b.strip().lower()


def tags_of(entity):
    return entity.get("tags") or []


def kept(entity, keep):
    return [tag for tag in tags_of(entity) if same(tag, keep)]


def show(tags):
    return ", ".join(tags) if tags else "(none)"


def preview(args):
    cosmos = Cosmos(args.env)
    topics = cosmos.query("topics", "SELECT * FROM c")
    matches = [t for t in topics if same(t["name"], args.topic)]
    if args.topic_id:
        matches = [t for t in matches if t["id"] == args.topic_id]
    if not matches:
        similar = [t["name"] for t in topics if args.topic.strip().lower() in t["name"].lower()]
        stop(f"no matching topic called {args.topic}. Similar names: {show(similar)}")
    if len(matches) > 1:
        print(f"{len(matches)} topics are called {args.topic}:")
        for t in matches:
            print(f"  by {t.get('createdByName')}, created {t.get('createdAt', '')[:10]}, "
                  f"{len(cosmos.entities(t['id']))} entities: --topic-id {t['id']}")
        stop("run the preview again with the --topic-id of the right one. Nothing was changed.")

    topic = matches[0]
    entities = sorted(cosmos.entities(topic["id"]), key=lambda e: e["name"].lower())
    changing = [e for e in entities if kept(e, args.keep) != tags_of(e)]
    path = os.path.expanduser(f"~/ratethings-{args.env}-tags-{time.strftime('%Y%m%d-%H%M%S', time.gmtime())}.json")
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w", encoding="utf-8") as file:
        json.dump({"env": args.env, "keep": args.keep, "topic": topic, "entities": entities}, file, ensure_ascii=False, indent=1)

    print(f"===== PREVIEW, {args.env}: nothing has been changed =====")
    print(f"Topic: {topic['name']}, by {topic.get('createdByName')}, created {topic.get('createdAt', '')[:10]}")
    print("\nTags in use now:")
    for tag, count in sorted(Counter(tag for e in entities for tag in tags_of(e)).items()):
        print(f"  {tag}: {count} ({'keep' if same(tag, args.keep) else 'remove'})")
    print("\nWhat would change:")
    for e in changing:
        print(f"  {e['name']}: {show(tags_of(e))} -> {show(kept(e, args.keep))}")
    print(f"\nEntities in the topic:       {len(entities)}")
    print(f"Would change:                {len(changing)}")
    print(f"Would keep {args.keep}:".ljust(29) + str(sum(bool(kept(e, args.keep)) for e in entities)))
    print(f"Would lose all their tags:   {sum(not kept(e, args.keep) for e in changing)}")
    print(f"Backup: {path}")


def load(path):
    with open(os.path.expanduser(path), encoding="utf-8") as file:
        return json.load(file)


def write(backup, before, after, word):
    """Moves each entity from before(entity) to after(entity), skipping any that no longer match before."""
    cosmos = Cosmos(backup["env"])
    current = {e["id"]: e for e in cosmos.entities(backup["topic"]["id"])}
    ready, already, skipped = [], 0, []
    for saved in backup["entities"]:
        now = current.get(saved["id"])
        if before(saved) == after(saved):
            continue
        if now is None:
            skipped.append(f"{saved['name']} (deleted since the preview)")
        elif tags_of(now) == after(saved):
            already += 1
        elif tags_of(now) != before(saved):
            skipped.append(f"{now['name']} (its tags were edited since the preview)")
        else:
            ready.append((now, after(saved)))

    print(f"{backup['env']}, topic {backup['topic']['name']}: {len(ready)} to change, {already} already done.")
    added = len(current.keys() - {e["id"] for e in backup["entities"]})
    if added:
        print(f"{added} added since the preview will be left alone.")
    changed = 0
    if ready:
        if input(f"Type {word} to go ahead: ").strip().lower() != word:
            stop("nothing was changed.")
        for entity, tags in ready:
            try:
                cosmos.set_tags(entity, tags)
                changed += 1
            except CosmosError as error:
                if error.status not in (404, 412):
                    print(f"Changed {changed} of {len(ready)} before this error. It is safe to run this again.")
                    raise
                skipped.append(f"{entity['name']} (edited just now)")

    print(f"Changed: {changed}")
    for item in skipped:
        print(f"Skipped: {item}")
    counts = Counter(tag for e in cosmos.entities(backup["topic"]["id"]) for tag in tags_of(e))
    print("Tags in the topic now: " + show([f"{tag} ({count})" for tag, count in sorted(counts.items())]))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    p = commands.add_parser("preview")
    p.add_argument("env", choices=["dev", "prod"])
    p.add_argument("--topic", default="Shopping")
    p.add_argument("--topic-id")
    p.add_argument("--keep", default="staple")
    for name in ("apply", "restore"):
        commands.add_parser(name).add_argument("backup")
    args = parser.parse_args()
    try:
        if args.command == "preview":
            preview(args)
            return
        backup = load(args.backup)
        old, new = tags_of, lambda e: kept(e, backup["keep"])
        if args.command == "apply":
            write(backup, old, new, "clean")
        else:
            write(backup, new, old, "restore")
    except (CosmosError, OSError) as error:
        stop(str(error))


if __name__ == "__main__":
    main()
