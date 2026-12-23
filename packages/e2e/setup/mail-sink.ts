import { writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import type { Socket } from "node:net";
import { join } from "node:path";

/** SMTP server that keeps every message in a file. */
export type MailSink = {
  readonly url: string;
  readonly close: () => Promise<void>;
};

const LINE_END = "\r\n";

/** Answers one connection: accepts every message, without TLS or authentication. */
function receiveMails(socket: Socket, keep: (message: string) => Promise<void>): void {
  let buffer = "";
  let message: string[] | undefined;

  const answer = (line: string): void => {
    const command = line.slice(0, 4).toUpperCase();

    if (command === "EHLO" || command === "HELO") {
      socket.write(`250 sink${LINE_END}`);
    } else if (command === "DATA") {
      message = [];
      socket.write(`354 End with a dot${LINE_END}`);
    } else if (command === "QUIT") {
      socket.end(`221 Bye${LINE_END}`);
    } else {
      socket.write(`250 OK${LINE_END}`);
    }
  };

  const read = (line: string): void => {
    if (message === undefined) {
      answer(line);
    } else if (line === ".") {
      const received = message.join("\n");

      message = undefined;
      void keep(received).then(() => socket.write(`250 Queued${LINE_END}`));
    } else {
      // The sender doubles the dot that starts a line, to tell it from the end of the message.
      message.push(line.startsWith(".") ? line.slice(1) : line);
    }
  };

  socket.setEncoding("utf8");
  socket.on("error", () => socket.destroy());
  socket.on("data", (chunk) => {
    const lines = `${buffer}${chunk.toString()}`.split(LINE_END);

    buffer = lines.pop() ?? "";
    lines.forEach(read);
  });
  socket.write(`220 sink ESMTP${LINE_END}`);
}

/**
 * Starts an SMTP server on a free port of this machine.
 *
 * @param folder - Existing folder that receives one file per message.
 */
export async function startMailSink(folder: string): Promise<MailSink> {
  let count = 0;
  const server = createServer((socket) => {
    receiveMails(socket, async (message) => {
      count += 1;
      await writeFile(join(folder, `${String(count).padStart(5, "0")}.eml`), message);
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();

  if (address === null || typeof address === "string") {
    throw new Error("The mail server listens on no port.");
  }

  return {
    url: `smtp://127.0.0.1:${address.port}`,
    close: async () => {
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    },
  };
}
