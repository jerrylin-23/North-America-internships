"""Emit Tesla internships as JSON for the local parser. Disabled in CI."""

import json
import sys
import time

from curl_cffi import requests

ORIGIN = "https://www.tesla.com"
SEARCH_URL = f"{ORIGIN}/careers/search/"
STATE_URL = f"{ORIGIN}/cua-api/apps/careers/state"

CRAWL_DELAY_S = 12  # robots.txt asks for 10
TIMEOUT_S = 45

MAX_ATTEMPTS = 2
BACKOFF_S = 30
MAX_BACKOFF_S = 45


def fetch_state():
    with requests.Session(impersonate="chrome") as session:
        # The careers page sets the cookies required by the state endpoint.
        page = session.get(SEARCH_URL, timeout=TIMEOUT_S)
        print(
            f"tesla_jobs: careers page -> HTTP {page.status_code}, "
            f"_abck={'_abck' in session.cookies}",
            file=sys.stderr,
            flush=True,
        )
        time.sleep(CRAWL_DELAY_S)

        for attempt in range(1, MAX_ATTEMPTS + 1):
            response = session.get(
                STATE_URL,
                headers={"accept": "application/json", "referer": SEARCH_URL},
                timeout=TIMEOUT_S,
            )
            status = response.status_code
            if status == 200:
                return response.json()

            print(f"tesla_jobs: attempt {attempt} -> HTTP {status}", file=sys.stderr, flush=True)
            if status != 429 or attempt == MAX_ATTEMPTS:
                raise RuntimeError(f"tesla state returned HTTP {status}")
            try:
                wait = int(response.headers.get("retry-after", ""))
            except ValueError:
                wait = BACKOFF_S
            time.sleep(min(max(wait, CRAWL_DELAY_S), MAX_BACKOFF_S))


def to_jobs(state):
    lookup = state.get("lookup") or {}
    locations = lookup.get("locations") or {}
    types = lookup.get("types") or {}
    listings = state.get("listings")
    if not isinstance(listings, list) or (listings and not types):
        raise ValueError("invalid Tesla listings or type lookup")

    intern_ids = {key for key, name in types.items() if str(name).lower() == "intern"}
    jobs = []
    for listing in listings:
        job_id = listing.get("id")
        if not job_id or str(listing.get("y")) not in intern_ids:
            continue
        jobs.append(
            {
                "title": listing.get("t") or "",
                "url": f"{ORIGIN}/careers/search/job/{job_id}",
                "location": locations.get(str(listing.get("l")), ""),
            }
        )
    return jobs


def main():
    try:
        jobs = to_jobs(fetch_state())
    except (requests.RequestsError, RuntimeError, ValueError) as exc:
        print(f"tesla_jobs: {exc}", file=sys.stderr)
        return 1
    json.dump(jobs, sys.stdout)
    return 0


if __name__ == "__main__":
    sys.exit(main())
