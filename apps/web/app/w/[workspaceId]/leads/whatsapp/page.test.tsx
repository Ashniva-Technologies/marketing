import { screen } from "@testing-library/react";
import type { WhatsAppAccountDTO, WhatsAppConversationDTO, WhatsAppMessageDTO } from "@ashniva/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => import("@/test-utils/next-navigation"));
vi.mock("next/link", () => import("@/test-utils/next-link"));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: vi.fn() }));

import { api } from "@/lib/api";
import { navigation } from "@/test-utils/next-navigation";
import { renderWithProviders, routeApi } from "@/test-utils";
import WhatsAppInboxPage from "./page";

const account = (over: Partial<WhatsAppAccountDTO> = {}): WhatsAppAccountDTO =>
  ({ id: "wa1", label: "Sales", isDefault: true, connected: true, phoneNumberId: "1001", wabaId: null, displayPhone: "+91 98200 41100", lastWebhookAt: null, lastError: null, ...over }) as WhatsAppAccountDTO;

const conversation: WhatsAppConversationDTO = {
  id: "c1",
  accountId: "wa1",
  accountLabel: "Sales",
  waId: "919876587991",
  profileName: "Rohan Mehta",
  leadId: null,
  leadName: null,
  lastMessageAt: "2026-12-11T09:51:14.797Z",
  lastMessageText: "Yes please, I'll come tomorrow evening",
  unread: 0,
  windowOpenUntil: "2026-12-12T09:51:14.797Z",
  ad: { id: "1202", headline: "Festive Sherwani Sale", campaignName: null },
} as WhatsAppConversationDTO;

const message = (over: Partial<WhatsAppMessageDTO>): WhatsAppMessageDTO =>
  ({ id: "m1", direction: "in", type: "text", text: "Hi", templateName: null, templateLanguage: null, attachment: null, mediaUrl: null, status: "received", error: null, auto: false, sentBy: null, createdAt: "2026-12-11T08:33:14.797Z", ...over }) as WhatsAppMessageDTO;

beforeEach(() => {
  vi.mocked(api).mockReset();
  // Like current Chrome: scrollIntoView returns a Promise, which must never reach React as an effect cleanup.
  HTMLElement.prototype.scrollIntoView = vi.fn(() => Promise.resolve()) as unknown as HTMLElement["scrollIntoView"];
  navigation.reset({ pathname: "/w/ws_1/leads/whatsapp" });
});

describe("WhatsApp inbox", () => {
  it("opens the newest chat with its messages", async () => {
    routeApi(api, {
      "GET /workspaces/ws_1/whatsapp/accounts": [account(), account({ id: "wa2", label: "Support", isDefault: false })],
      "GET /workspaces/ws_1/whatsapp/conversations": [conversation],
      "GET /workspaces/ws_1/whatsapp/conversations/c1/messages": [
        message({ id: "m1", text: "Is size 40 available?" }),
        message({ id: "m2", direction: "out", text: "Yes, in stock.", status: "delivered", sentBy: "Demo User", createdAt: "2026-12-11T08:48:14.797Z" }),
      ],
    });
    renderWithProviders(<WhatsAppInboxPage />);
    expect(await screen.findByText("Yes, in stock.")).toBeInTheDocument();
    expect(screen.getByText("Is size 40 available?")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Reply" })).toBeInTheDocument();
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalled();
  });
});
