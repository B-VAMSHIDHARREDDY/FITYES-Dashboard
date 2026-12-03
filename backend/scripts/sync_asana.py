"""Asana -> dashboard: pull the "Alle Partner" portfolio once, then register the webhooks that keep it current.

1. Pull: every partner project, task, custom field and task comment, saved to backend/data/asana_partners.json
   (JSON only, nothing goes into the database). The file is replaced in one step and stays as it was if the
   pull fails. The first pull reads the comments of every task (~1 request per task): expect several minutes.
2. Webhooks: one on the portfolio and one on each partner project, pointing at the API. From then on Asana
   pushes every change and the API updates the file itself (app/services/asana_webhooks.py); there is no
   need to pull again. Running the script again is safe: it keeps working webhooks and only adds what is
   missing (e.g. after the API was down for more than a day and Asana gave up on a webhook).

backend/.env needs:
    ASANA_TOKEN          Personal Access Token
    ASANA_WEBHOOK_URL    public https address of the API, e.g. https://dashboard.example.com
    ASANA_WEBHOOK_KEY    random string, the same value as in the API's .env

The API must be running and reachable at ASANA_WEBHOOK_URL while webhooks are registered: Asana checks the
address (handshake) before it accepts a webhook. If you pull on your laptop and the API runs on a server,
copy backend/data/asana_partners.json to the server's backend/data/ before registering.

Usage (from backend/):
    python -m scripts.sync_asana                  # pull everything, then register the webhooks
    python -m scripts.sync_asana --pull-only      # pull, no webhooks
    python -m scripts.sync_asana --webhooks-only  # (re)register webhooks, no pull
    python -m scripts.sync_asana --list           # our webhooks and their health
    python -m scripts.sync_asana --remove         # delete our webhooks (live updates stop)
    python -m scripts.sync_asana --full-comments  # pull, re-reading every task's comments
"""

from __future__ import annotations

import argparse
import logging

from app.core.config import settings
from app.db import asana_store
from app.services import asana_webhooks
from app.services.asana_sync import AsanaClient, AsanaSyncError, sync


def pull(full_comments: bool) -> None:
    r = sync(full_comments=full_comments)
    print(f"Pulled {r.projects} partner projects, {r.tasks} tasks, {r.fields} custom fields, {r.comments} comments "
          f"({r.stories_fetched} tasks asked for comments, {r.stories_reused} reused; {r.requests} Asana requests) "
          f"in {r.seconds}s -> {asana_store.REAL.path}")


def register(client: AsanaClient) -> None:
    print(f"Registering webhooks -> {settings.asana_webhook_url.rstrip('/')}{settings.api_prefix}"
          f"{asana_webhooks.ROUTE}/… (Asana checks each address, about a second per project)")
    r = asana_webhooks.register_all(client, settings.asana_portfolio_gid)
    print(f"Webhooks: {len(r.created)} created, {len(r.kept)} already active, {len(r.deleted)} old ones deleted, "
          f"{len(r.failed)} failed")
    for gid, why in r.failed.items():
        print(f"  failed {gid}: {why}")


def show(client: AsanaClient) -> None:
    ws = asana_webhooks.workspace_gid(client, settings.asana_portfolio_gid)
    hooks = asana_webhooks.list_webhooks(client, ws)
    if not hooks:
        print("No webhooks point at this dashboard.")
        return
    bad = 0
    for w in sorted(hooks, key=lambda w: ((w.get("resource") or {}).get("resource_type", ""),
                                          (w.get("resource") or {}).get("name") or "")):
        res = w.get("resource") or {}
        ok = w.get("active") and not (w.get("last_failure_at") and (w.get("last_failure_at") or "") >
                                      (w.get("last_success_at") or ""))
        bad += not ok
        line = (f"{'ok  ' if ok else 'FAIL'} {res.get('resource_type', '?'):9} {res.get('name') or res.get('gid')}"
                f"  (last success {w.get('last_success_at') or '-'})")
        if not ok:
            line += f"\n       active={w.get('active')} last failure {w.get('last_failure_at')}: " \
                    f"{w.get('last_failure_content') or ''}"
        print(line)
    print(f"{len(hooks)} webhooks, {bad} with problems" + (" - run with --webhooks-only to repair" if bad else ""))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--pull-only", action="store_true", help="pull the data, don't touch webhooks")
    mode.add_argument("--webhooks-only", action="store_true", help="register missing webhooks, no pull")
    mode.add_argument("--list", action="store_true", help="show our webhooks and their health")
    mode.add_argument("--remove", action="store_true", help="delete our webhooks")
    parser.add_argument("--full-comments", action="store_true",
                        help="re-read every task's comments during the pull")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    if not settings.asana_token:
        raise SystemExit("ASANA_TOKEN is not set in backend/.env")
    try:
        if not (args.webhooks_only or args.list or args.remove):
            pull(args.full_comments)
            if args.pull_only:
                return
        if (args.list or args.remove) and not (settings.asana_webhook_key and settings.asana_webhook_url):
            raise SystemExit("Set ASANA_WEBHOOK_URL and ASANA_WEBHOOK_KEY in backend/.env")
        client = AsanaClient(settings.asana_token)
        try:
            if args.list:
                show(client)
            elif args.remove:
                gone = asana_webhooks.remove_all(client, settings.asana_portfolio_gid)
                print(f"Deleted {len(gone)} webhooks. The data stays as it is but no longer updates.")
            else:
                register(client)
        finally:
            client.close()
    except AsanaSyncError as exc:
        raise SystemExit(str(exc)) from exc


if __name__ == "__main__":
    main()
