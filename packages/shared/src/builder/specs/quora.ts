/**
 * Quora Ads: campaign → ad set → ad. Quora's Ads API (partner access only) is read-only reporting, so nothing can be
 * created, paused or budgeted from here: this form only documents the structure for drafts.
 */
import { budgetFields, infoField, launchSection, nameField, opts, urlField } from "../common";
import type { PlatformBuilderSpec } from "../types";

export const quoraSpec: PlatformBuilderSpec = {
  platform: "QUORA",
  setup: [
    {
      key: "objective",
      label: "Objective",
      description: "What the campaign is for.",
      options: opts([
        ["CONVERSIONS", "Conversions", "Purchases, sign-ups and leads on your site."],
        ["TRAFFIC", "Traffic", "Clicks to your website."],
        ["AWARENESS", "Awareness", "Reach people reading about your topic."],
        ["LEAD_GENERATION", "Lead generation", "Leads through a Quora lead form."],
      ]),
    },
  ],
  campaign: {
    label: "Campaign",
    sections: [
      {
        id: "details",
        title: "Campaign",
        fields: [
          nameField("Campaign name", "Festive sale · Fashion questions"),
          infoField("quoraNote", "Create in Quora Ads Manager", "Quora's Ads API is read-only, so campaigns are created, paused and budgeted in Quora Ads Manager. Their stats sync here.", "warning"),
        ],
      },
      { id: "budget", title: "Budget", fields: budgetFields({ lifetime: false }) },
      launchSection(),
    ],
  },
  adGroup: {
    label: "Ad set",
    sections: [{ id: "details", title: "Ad set", fields: [nameField("Ad set name", "Topic · Fashion")] }],
  },
  ad: () => ({
    label: "Ad",
    sections: [
      {
        id: "creative",
        title: "Ad",
        fields: [
          nameField("Ad name", "Festive text ad"),
          { key: "headline", type: "text", label: "Headline", required: true, maxLength: 65, help: "Up to 65 characters." },
          { key: "body", type: "textarea", label: "Body", required: true, rows: 3, maxLength: 105, help: "Up to 105 characters." },
          urlField({ required: true }),
        ],
      },
    ],
  }),
  maxAdGroups: 10,
  maxAds: 20,
  previews: () => ["google_display"],
  apiCreatable: () => "Quora's Ads API is read-only, so campaigns can't be published from here.",
};
