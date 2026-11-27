import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Socket, TCPSocketListener } from "bun";
import { createSmtpMailer } from "../src/mail/mailer";
import { composeEmail } from "../src/mail/messages";
import enUS from "../src/mail/locales/en-US.json";

const PARAMETERS = {
  name: "Alice",
  url: "https://spendid.example.com/auth/verify-email?token=abc",
};

describe("composeEmail", () => {
  test("writes the English e-mail with the name and the link in place", () => {
    const email = composeEmail("verification", "en-US", PARAMETERS);

    expect(email.subject).toBe(enUS.verification.subject);
    expect(email.text).toContain("Hello Alice,");
    expect(email.text).toContain(PARAMETERS.url);
    expect(email.text).not.toMatch(/\{(name|url)\}/);
  });

  test("falls back to English for a language without translations", () => {
    expect(composeEmail("passwordReset", "fr-FR", PARAMETERS)).toEqual(
      composeEmail("passwordReset", "en-US", PARAMETERS),
    );
  });

  test("leaves a placeholder-like text of the parameters as it is", () => {
    const email = composeEmail("passwordReset", "en-US", {
      name: "{url}",
      url: PARAMETERS.url,
    });

    expect(email.text).toContain("Hello {url},");
  });
});

/** Text of the messages received by the SMTP server, from its headers to the end of its body. */
type ReceivedMessages = string[];

type SmtpSession = {
  inData: boolean;
  data: string;
  buffer: string;
};

/** Answers of a minimal SMTP server that accepts every message, without TLS or authentication. */
function answerCommand(socket: Socket<SmtpSession>, line: string): void {
  const command = line.slice(0, 4).toUpperCase();

  if (command === "EHLO" || command === "HELO") {
    socket.write("250 sink\r\n");
  } else if (command === "DATA") {
    socket.data.inData = true;
    socket.write("354 End with a dot\r\n");
  } else if (command === "QUIT") {
    socket.write("221 Bye\r\n");
    socket.end();
  } else {
    socket.write("250 OK\r\n");
  }
}

function readLines(socket: Socket<SmtpSession>, received: ReceivedMessages): void {
  let lineEnd = socket.data.buffer.indexOf("\r\n");

  while (lineEnd !== -1) {
    const line = socket.data.buffer.slice(0, lineEnd);

    socket.data.buffer = socket.data.buffer.slice(lineEnd + 2);

    if (!socket.data.inData) {
      answerCommand(socket, line);
    } else if (line === ".") {
      received.push(socket.data.data);
      socket.data.inData = false;
      socket.data.data = "";
      socket.write("250 Queued\r\n");
    } else {
      socket.data.data += `${line}\n`;
    }

    lineEnd = socket.data.buffer.indexOf("\r\n");
  }
}

describe("createSmtpMailer", () => {
  let server: TCPSocketListener<SmtpSession>;
  const received: ReceivedMessages = [];

  beforeAll(() => {
    server = Bun.listen<SmtpSession>({
      hostname: "127.0.0.1",
      port: 0,
      socket: {
        open(socket) {
          socket.data = {
            inData: false,
            data: "",
            buffer: "",
          };
          socket.write("220 sink ESMTP\r\n");
        },
        data(socket, chunk) {
          socket.data.buffer += chunk.toString();
          readLines(socket, received);
        },
      },
    });
  });

  afterAll(() => {
    server.stop(true);
  });

  test("sends a plain-text e-mail through the SMTP server of the URL, from the configured sender", async () => {
    const mailer = createSmtpMailer({
      url: `smtp://127.0.0.1:${server.port}`,
      from: "spendid <noreply@spendid.example.com>",
    });

    await mailer.send({
      to: "alice@example.org",
      subject: "Confirm your e-mail address for spendid",
      text: "Hello Alice,",
    });

    expect(received).toHaveLength(1);
    expect(received[0]).toContain("From: spendid <noreply@spendid.example.com>");
    expect(received[0]).toContain("To: alice@example.org");
    expect(received[0]).toContain("Subject: Confirm your e-mail address for spendid");
    expect(received[0]).toContain("Hello Alice,");
  });
});
