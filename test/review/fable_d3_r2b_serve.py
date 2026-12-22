#!/usr/bin/env python3
# ClearEvo.com DICOM Viewer - review round 2 (reviewer B): a Range server with a byte counter, a delay and a fault switch
# Copyright (C) 2026 Kasidit Yusuf
#
# This program is free software; you can redistribute it and/or modify it
# under the terms of the GNU General Public License as published by the Free
# Software Foundation; either version 2 of the License, or (at your option)
# any later version.
#
# This program is distributed in the hope that it will be useful, but WITHOUT
# ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or
# FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for
# more details: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
# Source: https://github.com/ykasidit/clearevo_online_tools
#
# Usage: fable_d3_r2b_serve.py PORT PUBLIC_DIR DATA_DIR
# Serves PUBLIC_DIR at / and DATA_DIR at /__data/ (GET with Range -> 206).
# GET /__stats -> {"bytes": body bytes served from /__data/, "ranges": requests}; /__reset zeroes it.
# GET /__set?delay=<ms>&fail=<0|1>: every later /__data/ range read waits delay ms; with fail=1 it answers 503.
import http.server, json, os, re, sys, time, urllib.parse

PUBLIC, DATA = os.path.abspath(sys.argv[2]), os.path.abspath(sys.argv[3])
stats = {'bytes': 0, 'ranges': 0}
knob = {'delay': 0, 'fail': 0}


class Handler(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path):
        p = path.split('?')[0].split('#')[0]
        if p.startswith('/__data/'):
            return os.path.join(DATA, os.path.basename(p))
        return os.path.join(PUBLIC, *[s for s in p.split('/') if s and s != '..'])

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def do_GET(self):
        p = self.path.split('?')[0]
        if p in ('/__stats', '/__reset', '/__set'):
            if p == '/__reset':
                stats['bytes'] = 0
                stats['ranges'] = 0
            if p == '/__set':
                q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
                for k in knob:
                    if k in q:
                        knob[k] = int(q[k][0])
            body = json.dumps({**stats, **knob}).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        m = re.match(r'bytes=(\d+)-(\d+)?', self.headers.get('Range') or '')
        if not (p.startswith('/__data/') and m):
            super().do_GET()
            return
        if knob['delay']:
            time.sleep(knob['delay'] / 1000)
        if knob['fail']:
            self.send_error(503)
            return
        f = self.translate_path(self.path)
        if not os.path.isfile(f):
            self.send_error(404)
            return
        size = os.path.getsize(f)
        a = int(m.group(1))
        b = min(size - 1, int(m.group(2)) if m.group(2) else size - 1)
        with open(f, 'rb') as fh:
            fh.seek(a)
            body = fh.read(b - a + 1)
        stats['bytes'] += len(body)
        stats['ranges'] += 1
        self.send_response(206)
        self.send_header('Content-Type', 'application/zip')
        self.send_header('Content-Range', f'bytes {a}-{b}/{size}')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Accept-Ranges', 'bytes')
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass


http.server.ThreadingHTTPServer(('127.0.0.1', int(sys.argv[1])), Handler).serve_forever()
