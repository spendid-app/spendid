import type { VueWrapper } from "@vue/test-utils";
import { describe, expect, test, vi } from "vitest";
import { defineComponent, h } from "vue";
import { useServerInfo } from "../../queries/serverInfo";
import { mountAppAt, serverInfo, serverInfoHandler, useMockedApi } from "../support/api";

const server = useMockedApi();

/** A page that prints what the application reads from the description of the instance. */
const ServerInfoProbe = defineComponent(function ServerInfoProbe() {
  const { limits, signUpMode } = useServerInfo();

  return () =>
    h("p", { "data-test": "server" }, `${signUpMode.value ?? "loading"} ${limits.value?.participantsPerGroup ?? ""}`);
});

async function probeText(wrapper: VueWrapper, expected: string): Promise<void> {
  await vi.waitFor(() => {
    expect(wrapper.get('[data-test="server"]').text()).toBe(expected);
  });
}

describe("useServerInfo", () => {
  test("reads the limits and the registration mode of the instance", async () => {
    server.use(serverInfoHandler(serverInfo({ registration: "invite" })));
    const { wrapper } = await mountAppAt(ServerInfoProbe);

    await probeText(wrapper, "invite 50");
  });

  test("closes sign-up for a registration mode that a later server added", async () => {
    server.use(serverInfoHandler(serverInfo({ registration: "mode_of_a_later_server" })));
    const { wrapper } = await mountAppAt(ServerInfoProbe);

    await probeText(wrapper, "closed 50");
  });
});
