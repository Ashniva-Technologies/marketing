import { describe, expect, it, vi } from "vitest";
import { clientLinkStatus, googleCustomerId, inviteClientLink, type ManagerLinkApi } from "../../src/google/manager-link";
import { clientAdAccountStatus, metaAdAccountId, requestClientAdAccount, requestClientPage, type PartnerApi } from "../../src/meta/partner-access";

describe("Google manager link (client onboarding)", () => {
  it("invites the client from the manager, with the manager as login-customer-id", async () => {
    const api: ManagerLinkApi = { post: vi.fn(async () => ({ result: { resourceName: "customers/1112223333/customerClientLinks/4445556666~7" } })) as never, search: vi.fn() };
    expect(await inviteClientLink(api, "111-222-3333", "444-555-6666")).toBe("customers/1112223333/customerClientLinks/4445556666~7");
    expect(api.post).toHaveBeenCalledWith("/customers/1112223333/customerClientLinks:mutate", { operation: { create: { clientCustomer: "customers/4445556666", status: "PENDING" } } }, "1112223333");
  });

  it("reads the newest link's status, preferring an active one", async () => {
    const rows = [
      { customerClientLink: { managerLinkId: "5", status: "REFUSED" } },
      { customerClientLink: { managerLinkId: "9", status: "PENDING" } },
    ];
    const api: ManagerLinkApi = { post: vi.fn(), search: vi.fn(async () => rows) };
    expect(await clientLinkStatus(api, "1112223333", "4445556666")).toEqual({ status: "PENDING", managerLinkId: "9" });
    expect(vi.mocked(api.search).mock.calls[0]![1]).toContain("customer_client_link.client_customer = 'customers/4445556666'");
    rows.push({ customerClientLink: { managerLinkId: "3", status: "ACTIVE" } });
    expect((await clientLinkStatus(api, "1112223333", "4445556666")).status).toBe("ACTIVE");
    expect(await clientLinkStatus({ post: vi.fn(), search: vi.fn(async () => []) }, "1112223333", "4445556666")).toEqual({ status: "NONE", managerLinkId: null });
    // A malformed id never reaches the query.
    expect((await clientLinkStatus(api, "1112223333", "x' OR 1=1")).status).toBe("NONE");
    expect(googleCustomerId(" 123-456 7890 ")).toBe("1234567890");
  });
});

describe("Meta partner request (client onboarding)", () => {
  it("asks for the ad account and Page with ADVERTISE and ANALYZE", async () => {
    const api: PartnerApi = { get: vi.fn(), post: vi.fn(async () => ({ success: true })) as never };
    await requestClientAdAccount(api, "900", "act_123456");
    await requestClientPage(api, "900", " 777 ");
    expect(api.post).toHaveBeenNthCalledWith(1, "/900/client_ad_accounts", { adaccount_id: "act_123456", permitted_tasks: '["ADVERTISE","ANALYZE"]' });
    expect(api.post).toHaveBeenNthCalledWith(2, "/900/client_pages", { page_id: "777", permitted_tasks: '["ADVERTISE","ANALYZE"]' });
  });

  it("is ACTIVE once listed as a client ad account, PENDING while the request waits", async () => {
    const get = vi.fn(async (path: string) => (path.endsWith("/client_ad_accounts") ? { data: [{ account_id: "1" }] } : { data: [{ ad_account: { account_id: "2" } }] }));
    const api: PartnerApi = { get: get as never, post: vi.fn() };
    expect(await clientAdAccountStatus(api, "900", "act_1")).toBe("ACTIVE");
    expect(await clientAdAccountStatus(api, "900", "2")).toBe("PENDING");
    expect(await clientAdAccountStatus(api, "900", "3")).toBe("NONE");
    expect(metaAdAccountId("https://adsmanager.facebook.com/x?act=42&y=1")).toBe("42");
  });
});
