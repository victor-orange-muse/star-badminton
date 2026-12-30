package io.github.victororangemuse.starbadminton;

import java.io.*;
import java.net.*;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.*;
import java.util.concurrent.*;

// One address, one immutable asset, one browser seat. No WebView or filesystem access.
final class LanServer implements Closeable {
    interface Page { InputStream open() throws IOException; }
    private final Page page;
    private final Runnable onInput;
    private final ServerSocket listener;
    private final String host, path;
    private final Set<Socket> sockets = ConcurrentHashMap.newKeySet();
    private final ExecutorService workers = Executors.newFixedThreadPool(6);
    private final BlockingQueue<String> inbox = new ArrayBlockingQueue<>(64);
    private volatile Peer peer;
    private String owner;

    private static class Peer {
        final Socket socket;
        final BlockingQueue<byte[]> queue = new ArrayBlockingQueue<>(12);
        Peer(Socket socket) { this.socket = socket; }
    }

    LanServer(InetAddress ip, Page source, Runnable onInput) throws IOException {
        this.onInput = onInput;
        page = source;
        byte[] random = new byte[12];
        new SecureRandom().nextBytes(random);
        path = "/r/" + Base64.getUrlEncoder().withoutPadding().encodeToString(random);
        listener = new ServerSocket(0, 4, ip);
        host = ip.getHostAddress() + ":" + listener.getLocalPort();
        new Thread(this::accept, "star-lan").start();
    }

    String url() { return "http://" + host + path; }
    String poll() { return inbox.poll(); }
    void send(String message) {
        Peer p = peer;
        if (p == null || message == null) return;
        byte[] data = message.getBytes(StandardCharsets.UTF_8);
        if (data.length > 65535 || !p.queue.offer(data)) closeQuiet(p.socket);
    }

    private static void closeQuiet(Closeable obj) {
        try { obj.close(); } catch (IOException ignored) {}
    }

    public void close() {
        closeQuiet(listener);
        for (Socket socket : sockets) closeQuiet(socket);
        workers.shutdownNow();
    }

    private void accept() {
        try {
            while (!listener.isClosed()) {
                Socket s = listener.accept();
                InetAddress ip = s.getInetAddress();
                if (sockets.size() >= 4 || !(ip.isSiteLocalAddress() ||
                      (ip.isLoopbackAddress() && listener.getInetAddress().isLoopbackAddress()))) {
                    closeQuiet(s);
                    continue;
                }
                sockets.add(s);
                if (listener.isClosed()) { closeQuiet(s); return; }
                workers.execute(() -> handle(s));
            }
        } catch (IOException | RejectedExecutionException stopped) {
            close();
        }
    }

    private static void write(OutputStream out, String s) throws IOException {
        out.write(s.getBytes(StandardCharsets.US_ASCII));
    }

    private void handle(Socket socket) {
        try (Socket s = socket) {
            s.setSoTimeout(3500);
            s.setTcpNoDelay(true);
            InputStream in = new BufferedInputStream(s.getInputStream());
            OutputStream out = s.getOutputStream();
            StringBuilder req = new StringBuilder();
            long deadline = System.nanoTime() + 4000000000L;
            while (req.length() < 8192 && System.nanoTime() < deadline) {
                int b = in.read();
                if (b < 0) return;
                req.append((char)b);
                int n = req.length();
                if (n >= 4 && b == 10 && req.substring(n-4).equals("\r\n\r\n")) break;
            }
            if (!req.toString().endsWith("\r\n\r\n")) return;
            String[] lines = req.toString().split("\r\n");
            Map<String,String> headers = new HashMap<>();
            for (int i=1; i<lines.length; i++) {
                int j = lines[i].indexOf(':');
                if (j < 1) return;
                String name = lines[i].substring(0,j).toLowerCase(Locale.ROOT);
                if (headers.put(name, lines[i].substring(j+1).trim()) != null) return;
            }
            if (!host.equals(headers.get("host"))) return;
            if (lines[0].equals("GET " + path + " HTTP/1.1")) {
                try (InputStream asset = page.open()) {
                    write(out, "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\n" +
                        "Cache-Control: no-store\r\nReferrer-Policy: no-referrer\r\n" +
                        "X-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nConnection: close\r\n\r\n");
                    byte[] buf = new byte[32768];
                    int n;
                    while ((n = asset.read(buf)) != -1) out.write(buf,0,n);
                }
                return;
            }
            String key = headers.get("sec-websocket-key");
            if (!lines[0].matches("GET " + path + "/ws/[a-f0-9]{32} HTTP/1\\.1") ||
                !("http://" + host).equals(headers.get("origin")) ||
                !"websocket".equalsIgnoreCase(headers.get("upgrade")) ||
                !"13".equals(headers.get("sec-websocket-version")) ||
                key == null || !key.matches("[A-Za-z0-9+/]{22}==")) {
                write(out, "HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
                return;
            }
            String digest = Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-1")
                .digest((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").getBytes(StandardCharsets.US_ASCII)));
            Peer p = new Peer(s);
            if (!join(p, lines[0])) {
                write(out, "HTTP/1.1 409 Conflict\r\nConnection: close\r\n\r\n");
                return;
            }
            write(out, "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\n" +
                "Connection: Upgrade\r\nSec-WebSocket-Accept: " + digest + "\r\n\r\n");
            workers.execute(() -> writer(p, out));
            s.setSoTimeout(6500);
            readFrames(p, new DataInputStream(in), out);
        } catch (IOException | java.security.NoSuchAlgorithmException | RejectedExecutionException ignored) {
            // Bad or interrupted connection. Discard the entire input stream.
        } finally {
            sockets.remove(socket);
            leave(socket);
        }
    }

    private synchronized boolean join(Peer p, String id) {
        if (peer != null || (owner != null && !owner.equals(id))) return false;
        owner = id;
        peer = p;
        inbox.clear();
        inbox.offer("joined");
        onInput.run();
        return true;
    }

    private synchronized void leave(Socket s) {
        if (peer == null || peer.socket != s) return;
        peer = null;
        if (!inbox.offer("gone")) { inbox.clear(); inbox.offer("gone"); }
        onInput.run();
    }

    private void writer(Peer p, OutputStream out) {
        try {
            while (peer == p && !p.socket.isClosed()) {
                byte[] data = p.queue.poll(500, TimeUnit.MILLISECONDS);
                if (data != null) frame(out, 1, data);
            }
        } catch (IOException | InterruptedException stopped) {
            closeQuiet(p.socket);
        }
    }

    private static void frame(OutputStream out, int op, byte[] data) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream(data.length+4);
        buf.write(128 | op);
        if (data.length < 126) buf.write(data.length);
        else { buf.write(126); buf.write(data.length >> 8); buf.write(data.length); }
        buf.write(data);
        synchronized (out) { out.write(buf.toByteArray()); }
    }

    private void readFrames(Peer p, DataInputStream in, OutputStream out) throws IOException {
        long start = System.nanoTime();
        int count = 0;
        while (p == peer) {
            int op = in.readUnsignedByte(), size = in.readUnsignedByte();
            if (System.nanoTime() - start > 1000000000L) { count = 0; start = System.nanoTime(); }
            if (++count > 120 || size < 128 || (op != 129 && op != 136 && op != 137 && op != 138)) return;
            size &= 127;
            if (size == 127 || (op != 129 && size > 125)) return;
            if (size == 126) size = in.readUnsignedShort();
            if (size > 512) return;
            byte[] mask = new byte[4], data = new byte[size];
            in.readFully(mask);
            in.readFully(data);
            for (int i=0; i<size; i++) data[i] ^= mask[i%4];
            if (op == 136) { frame(out, 8, new byte[0]); return; }
            if (op == 137) frame(out, 10, data);
            if (op != 129) continue;
            String message = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(data)).toString();
            if (!message.startsWith("{") || !inbox.offer(message)) return;
            if (inbox.size() == 1) onInput.run();
        }
    }
}
