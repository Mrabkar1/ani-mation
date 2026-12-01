from rest_framework.response import Response


def ok(data=None, status=200, **extra):
    """The UI's success envelope: {"success": true, "data": ..., **extra}."""
    body = {"success": True}
    if data is not None:
        body["data"] = data
    body.update(extra)
    return Response(body, status=status)


def limit_offset(request, default_limit=500, max_limit=1000):
    """Optional ?limit=&offset= paging for list endpoints (the UI loads full lists)."""
    try:
        limit = min(max(int(request.query_params.get("limit", default_limit)), 1), max_limit)
    except (TypeError, ValueError):
        limit = default_limit
    try:
        offset = max(int(request.query_params.get("offset", 0)), 0)
    except (TypeError, ValueError):
        offset = 0
    return limit, offset
