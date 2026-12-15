"""本地预览服务器：修正 .mjs / .webmanifest 的 MIME 类型。

Python 自带的 http.server 不认识 .mjs，会返回 text/plain，
浏览器按规范拒绝加载 ES Module（作业检查器页因此打不开）。
GitHub Pages 没有这个问题；本地预览请用这个脚本：

    python serve.py 8000
"""
import http.server
import mimetypes
import sys

mimetypes.add_type('text/javascript', '.mjs')
mimetypes.add_type('application/javascript', '.js')
mimetypes.add_type('application/manifest+json', '.webmanifest')
mimetypes.add_type('text/calendar', '.ics')
mimetypes.add_type('image/svg+xml', '.svg')

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


if __name__ == '__main__':
    with http.server.ThreadingHTTPServer(('127.0.0.1', PORT), Handler) as httpd:
        print(f'课历本地预览： http://127.0.0.1:{PORT}')
        httpd.serve_forever()
