package io.github.victororangemuse.starbadminton;

import java.io.*;
import java.net.*;

public class ServerHarness {
    public static void main(String[] args) throws Exception {
        try (LanServer room = new LanServer(InetAddress.getByName("127.0.0.1"),
                () -> new FileInputStream("index.html"), () -> {})) {
            System.out.println(room.url());
            BufferedReader input = new BufferedReader(new InputStreamReader(System.in));
            Thread bridge = new Thread(() -> {
                try {
                    String line;
                    while ((line = input.readLine()) != null) room.send(line);
                } catch (IOException ignored) {}
                room.close();
            });
            bridge.start();
            while (bridge.isAlive()) {
                String packet = room.poll();
                if (packet != null) System.out.println(packet);
                else Thread.sleep(2);
            }
        }
    }
}
