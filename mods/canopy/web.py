"""Asks Jira and Azure DevOps over the web. Imported only when that is needed: loading it takes longer than looking at the worktrees does. Python 3.9 stdlib only."""
import base64
import urllib.error
import urllib.request

Refused = urllib.error.HTTPError


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_):  # a refused sign-in answers with a redirect; the token must not follow it
        return None


def basic(user, secret):
    """The sign-in that Jira and Azure DevOps take a token by."""
    return "Basic " + base64.b64encode(f"{user}:{secret}".encode()).decode()


def ask(url, headers, data=None, timeout=20):
    """What an address answers, as text."""
    req = urllib.request.Request(url, data=data, headers={"Accept": "application/json", **headers})
    with urllib.request.build_opener(NoRedirect).open(req, timeout=timeout) as r:
        return r.read().decode()
