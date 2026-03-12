export class Router {
  constructor() {
    this.routes = [];
  }

  get(pathname, handler) {
    this.add('GET', pathname, handler);
  }

  post(pathname, handler) {
    this.add('POST', pathname, handler);
  }

  put(pathname, handler) {
    this.add('PUT', pathname, handler);
  }

  delete(pathname, handler) {
    this.add('DELETE', pathname, handler);
  }

  add(method, pathname, handler) {
    this.routes.push({ method, pathname, handler, matcher: compilePath(pathname) });
  }

  async handle(req, res, url) {
    const method = req.method || 'GET';

    for (const route of this.routes) {
      if (route.method !== method) {
        continue;
      }

      const match = route.matcher.exec(url.pathname);

      if (!match) {
        continue;
      }

      const params = {};

      route.matcher.keys.forEach((key, index) => {
        params[key] = decodeURIComponent(match[index + 1]);
      });

      await route.handler(req, res, { params, url });
      return true;
    }

    return false;
  }
}

function compilePath(pathname) {
  const keys = [];
  const pattern = pathname.replace(/:[^/]+/g, (segment) => {
    keys.push(segment.slice(1));
    return '([^/]+)';
  });
  const matcher = new RegExp(`^${pattern}$`);
  matcher.keys = keys;
  return matcher;
}
