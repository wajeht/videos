import { afterEach, describe, expect, it, vi } from "bun:test";

import type { AuthStateDto } from "@/api.js";

import { createAuth } from "./useAuth.js";

function createClient() {
  return {
    selectProfile: vi.fn(async () => undefined),
    clearProfile: vi.fn(async () => undefined),
    changePassword: vi.fn(async () => undefined),
    getAuthState: vi.fn<(signal?: AbortSignal) => Promise<AuthStateDto>>(),
    login: vi.fn(async () => undefined),
    logout: vi.fn(async () => undefined),
    setupAdminProfile: vi.fn(async () => undefined),
    setupPassword: vi.fn(async () => undefined),
  };
}

describe("createAuth", () => {
  afterEach(() => vi.useRealTimers());

  it("authenticates from the server session", async () => {
    const client = createClient();
    client.getAuthState.mockResolvedValue({
      authenticated: true,
      profile: null,
      profileSelectionKey: null,
      passwordConfigured: true,
      adminProfileRequired: false,
      setupEnabled: false,
      setupTokenRequired: false,
    });

    const auth = createAuth({ client });
    await auth.initialize();

    expect(auth.state.status).toBe("authenticated");
    expect(client.getAuthState).toHaveBeenCalledWith(expect.any(AbortSignal));
  });

  it("resumes admin setup from the server after saving the library password", async () => {
    const client = createClient();
    client.getAuthState.mockResolvedValue({
      authenticated: true,
      profile: null,
      profileSelectionKey: null,
      passwordConfigured: true,
      adminProfileRequired: true,
      setupEnabled: false,
      setupTokenRequired: false,
    });
    const auth = createAuth({ client });
    await auth.setupPassword("shared-library-password", "shared-library-password", "setup-token");
    expect(client.setupPassword).toHaveBeenCalledWith(
      "shared-library-password",
      "shared-library-password",
      "setup-token",
    );
    expect(client.login).toHaveBeenCalledWith("shared-library-password");
    expect(auth.state.adminProfileRequired).toBe(true);
    const refreshed = createAuth({ client });
    await refreshed.initialize();
    expect(refreshed.state.adminProfileRequired).toBe(true);
    client.getAuthState.mockResolvedValue({
      authenticated: true,
      profile: null,
      profileSelectionKey: null,
      passwordConfigured: true,
      adminProfileRequired: false,
      setupEnabled: false,
      setupTokenRequired: false,
    });
    await refreshed.setupAdminProfile("Admin", "profile-password");
    expect(client.setupAdminProfile).toHaveBeenCalledWith("Admin", "profile-password");
    expect(refreshed.state.adminProfileRequired).toBe(false);
    auth.dispose();
    refreshed.dispose();
  });

  it("moves stalled session checks to a retryable error", async () => {
    vi.useFakeTimers();
    const client = createClient();
    client.getAuthState.mockImplementation(
      (signal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        }),
    );

    const auth = createAuth({ client });
    const initialization = auth.initialize();
    await vi.advanceTimersByTimeAsync(10_000);
    await initialization;

    expect(auth.state.status).toBe("error");
    expect(auth.state.error).toBe("Session check timed out. Try again.");
  });

  it("reports every session-cookie change", async () => {
    const client = createClient();
    client.getAuthState.mockResolvedValue({
      authenticated: true,
      profile: null,
      profileSelectionKey: null,
      passwordConfigured: true,
      adminProfileRequired: false,
      setupEnabled: false,
      setupTokenRequired: false,
    });
    const onSessionChange = vi.fn();
    const auth = createAuth({ client, onSessionChange });

    await auth.login("password");
    await auth.changePassword("password", "new-password", "new-password");
    await auth.logout();

    expect(onSessionChange).toHaveBeenCalledTimes(3);
  });
  it("ignores an older session check after a profile switch", async () => {
    const client = createClient();
    let releaseFirst!: (state: AuthStateDto) => void;
    client.getAuthState.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseFirst = resolve;
        }),
    );
    const newState: AuthStateDto = {
      authenticated: true,
      passwordConfigured: true,
      adminProfileRequired: false,
      setupEnabled: false,
      setupTokenRequired: false,
      profile: { id: "new", name: "New", role: "member", isLocked: false },
      profileSelectionKey: "new-selection",
    };
    client.getAuthState.mockResolvedValueOnce(newState);
    const auth = createAuth({ client });
    const first = auth.initialize();
    await auth.selectProfile("new", "");
    releaseFirst({ ...newState, profile: null, profileSelectionKey: null });
    await first;
    expect(auth.state.profile?.id).toBe("new");
    auth.dispose();
  });
  it("updates only the selected profile name without resetting the session", async () => {
    const client = createClient();
    client.getAuthState.mockResolvedValue({
      authenticated: true,
      profile: { id: "member", name: "Member", role: "member", isLocked: false },
      profileSelectionKey: "selection",
      passwordConfigured: true,
      adminProfileRequired: false,
      setupEnabled: false,
      setupTokenRequired: false,
    });
    const onSessionChange = vi.fn();
    const auth = createAuth({ client, onSessionChange });
    await auth.initialize();
    onSessionChange.mockClear();
    auth.updateProfileName("other", "Other name");
    expect(auth.state.profile?.name).toBe("Member");
    auth.updateProfileName("member", "Renamed");
    expect(auth.state.profile?.name).toBe("Renamed");
    expect(auth.state.status).toBe("authenticated");
    expect(auth.state.profileSelectionKey).toBe("selection");
    expect(onSessionChange).not.toHaveBeenCalled();
    expect(client.getAuthState).toHaveBeenCalledOnce();
    auth.dispose();
  });
});
