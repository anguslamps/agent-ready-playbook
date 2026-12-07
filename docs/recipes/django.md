# Recipe · Django

**Status: unexecuted.** The snippets were written against the official Django docs (5.2 LTS and the current 6.x "stable" docs), reviewed 2026-12-06. They need Django 5.2+ for `HttpRequest.get_preferred_type()`. Nothing was run in this repository. Pin your version, then port the assertions from [`test/recipes.test.mjs`](../../test/recipes.test.mjs) to your test client or a live server.

Docs used: [Request and response objects](https://docs.djangoproject.com/en/stable/ref/request-response/) · [Middleware](https://docs.djangoproject.com/en/stable/topics/http/middleware/) · [Sitemaps framework](https://docs.djangoproject.com/en/stable/ref/contrib/sitemaps/) · [URL dispatcher and `ResolverMatch`](https://docs.djangoproject.com/en/stable/ref/urlresolvers/) · [Error views](https://docs.djangoproject.com/en/stable/ref/views/#error-views) · [Built-in template filters](https://docs.djangoproject.com/en/stable/ref/templates/builtins/)

The snippets assume a `guides` app with a `Guide` model (`slug`, `title`, `summary`, `updated`, `body_markdown`, `published`), `get_absolute_url()` returning `/guides/<slug>`, and a `SITE_URL = "https://docs.example.com"` setting.

## 1 · HTML before JavaScript

Server-rendered Django templates are already the right shape. The traps come from what gets added later:

- **A front-end app mounted on a Django shell.** A template that renders only `<div id="root">` plus a bundle loses the advantage. Render the content in the template and let JavaScript enhance it.
- **Error pages.** `handler404` and `handler500` are used only when `DEBUG = False`. Test with production settings so a "not found" page really returns `404`.
- **Escaping.** Templates auto-escape. Don't pass content through `|safe` or `mark_safe()` except for the JSON-LD string below, which is escaped first.

## 2 · llms.txt and Markdown alternates

*Unexecuted example — written against Django 5.2 / 6.x docs, reviewed 2026-12-06:*

```python
# guides/views.py
import json
from django.conf import settings
from django.http import Http404, HttpResponse
from django.shortcuts import render
from django.utils.cache import patch_vary_headers
from django.utils.safestring import mark_safe
from django.views.decorators.http import require_safe

from .models import Guide

MARKDOWN = "text/markdown; charset=utf-8"


def guide_markdown(guide):
    steps = guide.body_markdown.strip()
    return (
        f"# {guide.title}\n\n> {guide.summary}\n\n"
        f"Updated: {guide.updated:%Y-%m-%d}\n"
        f"Canonical HTML: {settings.SITE_URL}{guide.get_absolute_url()}\n\n{steps}\n"
    )


def json_ld(data):
    # Escape characters that could close <script>; the output is still valid JSON.
    text = json.dumps(data, ensure_ascii=False)
    text = text.replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")
    return mark_safe(text)


@require_safe  # GET/HEAD only
def guide_detail(request, slug):
    try:
        guide = Guide.objects.get(slug=slug, published=True)
    except Guide.DoesNotExist:
        raise Http404("No guide has that slug.")
    # Server preference order: HTML first, so */* gets HTML.
    if request.get_preferred_type(["text/html", "text/markdown"]) == "text/markdown":
        response = HttpResponse(guide_markdown(guide), content_type=MARKDOWN)
    else:
        url = f"{settings.SITE_URL}{guide.get_absolute_url()}"
        response = render(request, "guides/detail.html", {
            "guide": guide,
            "json_ld": json_ld({
                "@context": "https://schema.org",
                "@type": "TechArticle",
                "headline": guide.title,
                "description": guide.summary,
                "dateModified": guide.updated.isoformat(),
                "url": url,
            }),
        })
        response["Link"] = f'<{guide.get_absolute_url()}.md>; rel="alternate"; type="text/markdown"'
    patch_vary_headers(response, ["Accept"])
    return response


@require_safe
def guide_markdown_view(request, slug):
    try:
        guide = Guide.objects.get(slug=slug, published=True)
    except Guide.DoesNotExist:
        return HttpResponse("# Not found\n", status=404, content_type=MARKDOWN)
    return HttpResponse(guide_markdown(guide), content_type=MARKDOWN)


@require_safe
def llms_txt(request):
    lines = ["# Example Widgets docs", "", "> Synthetic documentation. Every guide is also available as Markdown.", "", "## Guides"]
    for g in Guide.objects.filter(published=True).order_by("slug"):
        md_url = f"{settings.SITE_URL}{g.get_absolute_url()}.md"
        lines.append("- [" + g.title + "](" + md_url + "): " + g.summary)
    return HttpResponse("\n".join(lines) + "\n", content_type="text/plain; charset=utf-8")
```

```django
{# guides/templates/guides/detail.html #}
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>{{ guide.title }}</title>
  <link rel="canonical" href="{{ settings_site_url }}{{ guide.get_absolute_url }}">
  <link rel="alternate" type="text/markdown" href="{{ guide.get_absolute_url }}.md">
  <script type="application/ld+json">{{ json_ld }}</script>
</head>
<body>
  <main><article>
    <h1>{{ guide.title }}</h1>
    <p>{{ guide.summary }}</p>
    <p>Updated <time datetime="{{ guide.updated|date:'Y-m-d' }}">{{ guide.updated|date:'Y-m-d' }}</time></p>
    {# render body_markdown to HTML with your Markdown library, sanitised #}
    <p><a href="{{ guide.get_absolute_url }}.md">Markdown version</a></p>
  </article></main>
</body>
</html>
```

`settings_site_url` stands in for however you expose `SITE_URL` to templates, such as a context processor.

Why not use the `json_script` filter? It emits `<script type="application/json">`, not `application/ld+json`. The small `json_ld()` helper above does the same escaping and keeps the right type.

## 3 · JSON-LD

Shown above: built from the model in the view, escaped, and inlined once. Test it by parsing the block from `client.get(...).content` and comparing `headline` with the `<h1>`.

## 4 · robots.txt and sitemap

*Unexecuted example — written against Django 5.2 / 6.x docs, reviewed 2026-12-06:*

```python
# guides/sitemaps.py
from django.contrib.sitemaps import Sitemap
from .models import Guide


class GuideSitemap(Sitemap):
    protocol = "https"

    def items(self):
        return Guide.objects.filter(published=True).order_by("slug")

    def lastmod(self, obj):
        return obj.updated
```

```python
# project/urls.py  ("django.contrib.sitemaps" must be in INSTALLED_APPS)
from django.conf import settings
from django.contrib.sitemaps.views import sitemap
from django.http import HttpResponse
from django.urls import path
from django.views.decorators.http import require_safe

from guides import views
from guides.sitemaps import GuideSitemap


@require_safe
def robots_txt(request):
    return HttpResponse(
        f"User-agent: *\nAllow: /\nDisallow: /admin/\nDisallow: /account/\n"
        f"Sitemap: {settings.SITE_URL}/sitemap.xml\n",
        content_type="text/plain; charset=utf-8",
    )


urlpatterns = [
    path("robots.txt", robots_txt),
    path("llms.txt", views.llms_txt),
    path("sitemap.xml", sitemap, {"sitemaps": {"guides": GuideSitemap}},
         name="django.contrib.sitemaps.views.sitemap"),
    path("guides/<slug:slug>.md", views.guide_markdown_view),
    path("guides/<slug:slug>", views.guide_detail),
    # api/ routes below
]
```

The sitemap framework takes the domain from the Sites framework if it's installed, or from the current request otherwise. Make sure `ALLOWED_HOSTS` is strict, or configure the Sites framework, so a forged `Host` header can't change sitemap URLs. The `<slug:slug>.md` pattern relies on the slug converter not matching `.`. Check that `/guides/x.md` resolves to the Markdown view in your URLconf.

## 5 · RFC 9457 errors

Return problem documents from API views, and convert stray exceptions under `/api/` in middleware. `process_exception` runs for exceptions raised by a view, including `Http404`.

*Unexecuted example — written against Django 5.2 / 6.x docs, reviewed 2026-12-06:*

```python
# guides/problems.py
import json
import uuid
from django.http import Http404, HttpResponse

NEXT = {
    "not_found": "Check the identifier; list resources at /api/guides.",
    "method_not_allowed": "Use GET or HEAD.",
    "internal_error": "Retry a read later with backoff. Quote the instance value when reporting it.",
}


def problem(request, status, code, detail, headers=None):
    request_id = getattr(request, "request_id", None) or str(uuid.uuid4())
    body = {
        "type": f"/agents#{code}", "title": code.replace("_", " "), "status": status,
        "detail": detail, "instance": f"urn:request:{request_id}", "code": code,
        "retryable": status >= 500,
        "next_steps": [{"action": "read_guidance", "description": NEXT[code], "url": "/agents"}],
    }
    response = HttpResponse(json.dumps(body), status=status,
                            content_type="application/problem+json; charset=utf-8",
                            headers={"Cache-Control": "no-store", **(headers or {})})
    request.error_code = code
    return response


class ApiProblemMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        return self.get_response(request)

    def process_exception(self, request, exception):
        if not request.path.startswith("/api/"):
            return None  # HTML pages keep Django's handler404/handler500
        if isinstance(exception, Http404):
            return problem(request, 404, "not_found", "Unknown API resource.")
        return problem(request, 500, "internal_error", "The request could not be completed.")
```

`require_safe` and `require_GET` return a plain `HttpResponseNotAllowed` (`405` with `Allow`). If API clients need a problem body there, check the method in the API view and return `problem(request, 405, "method_not_allowed", ..., {"Allow": "GET, HEAD"})`. An unmatched `/api/...` URL never reaches a view, so `process_exception` doesn't run. Add a catch-all `re_path(r"^api/", api_not_found)` last in the API URLconf.

## 6 · OpenAPI and MCP

Django itself doesn't generate OpenAPI. Use the generator that matches your API layer (for example, Django REST Framework with a schema generator, or a framework that builds OpenAPI from type hints). Serve the document and test real responses against it. For MCP, follow the playbook's [adapter pattern](../02-api-mcp.md): a separate process using the official MCP SDK for your language that calls the documented Django API as the caller, as the [reference app's adapter](../../examples/reference-app/mcp.mjs) does in JavaScript. Don't add a second, privileged path into your models.

## 7 · Server-side logging

Middleware sees the final response, including the `500` Django builds from an unhandled exception. `request.resolver_match.route` gives the URL pattern instead of the raw path.

*Unexecuted example — written against Django 5.2 / 6.x docs, reviewed 2026-12-06:*

```python
# guides/logging_middleware.py
import json
import logging
import re
import time
import uuid

log = logging.getLogger("agent.http")

# Synthetic prefixes; maintain your own list from operator documentation.
DECLARED_FAMILIES = [("ExampleAgent", re.compile(r"^ExampleAgent/\d")), ("curl", re.compile(r"^curl/"))]


def declared_family(user_agent):
    ua = (user_agent or "")[:256]
    return next((name for name, pattern in DECLARED_FAMILIES if pattern.match(ua)), None)


class AgentRequestLogMiddleware:
    """Put this first in MIDDLEWARE so it times the whole stack."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        request.request_id = str(uuid.uuid4())
        started = time.monotonic()
        response = self.get_response(request)
        declared = declared_family(request.headers.get("User-Agent"))
        match = getattr(request, "resolver_match", None)
        log.info(json.dumps({
            "event": "http.completed",
            "request_id": request.request_id,
            "route_template": match.route if match else "unmatched",
            "method": request.method if request.method in ("GET", "HEAD", "POST") else "OTHER",
            "status": response.status_code,
            "duration_ms": round((time.monotonic() - started) * 1000),
            "client_kind": "declared_agent" if declared else "unknown",
            "declared_agent": declared,
            "verification": "unknown",  # only from a trusted edge, never a request header
            "error_code": getattr(request, "error_code", None),
        }))
        response["X-Request-Id"] = request.request_id
        return response
```

Don't log `request.get_full_path()` (it includes the query string), `request.META` wholesale, or `HTTP_USER_AGENT` raw. If a trusted proxy adds a verification header, strip any client-supplied copy at that proxy, and read it here only when the request came through the proxy.

## What remains unknown

- None of this ran. In particular: the `<slug:slug>.md` URL pattern, `process_exception` ordering with other middleware, and `resolver_match` on error paths.
- Async views and ASGI servers work with the same middleware shape only if it is sync/async compatible. See the middleware docs.
- Your Markdown-to-HTML renderer and sanitiser are not covered.
