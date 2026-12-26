"""Lets a phone on the same Wi-Fi play. Phones only give a page the camera over https,
so this makes a certificate for this computer (kept in ~/.fit-the-wall, never shared)."""
import functools, http.server, os, pathlib, socket, ssl, subprocess, sys, threading, webbrowser

HERE = pathlib.Path(__file__).resolve().parent
PORT = int(os.environ.get("PORT", 8778))
SHARE = {"index.html", "style.css", "game.js", "tracker.js", "poses.js", "sound.js", "manifest.json", "icon.png"}


def my_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("192.0.2.1", 9))  # nothing is sent, this only picks the Wi-Fi address
        return s.getsockname()[0]
    except OSError:
        sys.exit("No Wi-Fi found. Connect this computer to the same Wi-Fi as the phone and try again.")
    finally:
        s.close()


def certificate(ip):
    d = pathlib.Path.home() / ".fit-the-wall"
    d.mkdir(mode=0o700, exist_ok=True)
    pem = d / f"{ip}.pem"
    if not pem.exists():
        conf = d / "c.cnf"
        conf.write_text(f"[req]\nprompt=no\ndistinguished_name=n\nx509_extensions=e\n[n]\nCN=Fit the Wall\n[e]\nsubjectAltName=IP:{ip}\nextendedKeyUsage=serverAuth\n")
        key, crt = d / "k", d / "c"
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "365", "-config", conf, "-keyout", key, "-out", crt], check=True, capture_output=True)
        pem.touch(mode=0o600)
        pem.write_text(key.read_text() + crt.read_text())
        for f in (key, crt, conf):
            f.unlink()
    return pem


class Game(http.server.SimpleHTTPRequestHandler):
    allowed = SHARE
    timeout = 20

    def send_head(self):
        name = self.path.split("?")[0].lstrip("/") or "index.html"
        if name not in self.allowed:
            self.send_error(404)
            return None
        return super().send_head()

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, *a):
        pass


class Desk(Game):
    allowed = {"phone.html", "style.css"}


ip = my_ip()
link = f"https://{ip}:{PORT}"
ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
ctx.load_cert_chain(certificate(ip))
phone = http.server.ThreadingHTTPServer((os.environ.get("BIND", ip), PORT), functools.partial(Game, directory=HERE))
phone.socket = ctx.wrap_socket(phone.socket, server_side=True, do_handshake_on_connect=False)
desk = http.server.ThreadingHTTPServer(("127.0.0.1", PORT + 1), functools.partial(Desk, directory=HERE))
threading.Thread(target=desk.serve_forever, daemon=True).start()
if "BIND" not in os.environ:
    webbrowser.open(f"http://localhost:{PORT + 1}/phone.html?u={link}")
print(f"On the phone, open {link}\nThe phone must be on the same Wi-Fi. Close this window when you are done playing.", flush=True)
try:
    phone.serve_forever()
except KeyboardInterrupt:
    pass
