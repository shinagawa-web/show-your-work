import http.cookiejar
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

BASE = "http://127.0.0.1:3000"
JST = timezone(timedelta(hours=9))


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def create(name):
    jar = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar), NoRedirect)
    html = opener.open(BASE + "/orders/new").read().decode()
    token = re.search(r'name="authenticity_token" value="([^"]+)"', html).group(1)
    data = urllib.parse.urlencode(
        {"authenticity_token": token, "order[name]": name, "commit": "Create Order"}
    ).encode()
    actual = datetime.now(JST).strftime("%Y-%m-%d %H:%M:%S")
    try:
        resp = opener.open(BASE + "/orders", data)
        status, location = resp.status, resp.headers.get("Location", "")
    except urllib.error.HTTPError as e:
        status, location = e.code, e.headers.get("Location", "")
    m = re.search(r"/orders/(\d+)$", location)
    print(f"{actual}\t{m.group(1) if m else ''}\t{status}\t{location}")


def show(order_id):
    sys.stdout.write(urllib.request.urlopen(f"{BASE}/orders/{order_id}.json").read().decode())


if __name__ == "__main__":
    {"create": create, "show": show}[sys.argv[1]](sys.argv[2])
