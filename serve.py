from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import webbrowser


def start_server(handler):
    try:
        return ThreadingHTTPServer(("127.0.0.1", 41731), handler)
    except OSError:
        return ThreadingHTTPServer(("127.0.0.1", 0), handler)


def main():
    directory = Path(__file__).resolve().parent
    handler = partial(SimpleHTTPRequestHandler, directory=str(directory))
    with start_server(handler) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print(f"재고 관리 앱: {url}", flush=True)
        print("브라우저가 열리지 않으면 위 주소를 Chrome 또는 Edge에 붙여넣으세요.", flush=True)
        print("종료하려면 Ctrl+C를 누르세요.", flush=True)
        try:
            webbrowser.open(url)
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()

