/**
 * Reddit Ads: campaign → ad group → ad. The form is here so drafts and the ad-format gallery cover Reddit; publishing
 * new campaigns from Ashniva is not offered yet, so campaigns are made in Reddit Ads Manager and synced and managed
 * (pause, resume, budget) from here. API: https://ads-api.reddit.com/docs/v3/
 */
import { budgetFields, infoField, launchSection, nameField, opts, urlField } from "../common";
import type { PlatformBuilderSpec } from "../types";

export const redditSpec: PlatformBuilderSpec = {
  platform: "REDDIT",
  setup: [
    {
      key: "objective",
      label: "Objective",
      description: "What the campaign is for.",
      options: opts([
        ["CLICKS", "Traffic", "Clicks to your website."],
        ["CONVERSIONS", "Conversions", "Purchases, sign-ups and leads on your site."],
        ["IMPRESSIONS", "Brand awareness", "Reach as many people as possible."],
        ["VIDEO_VIEWABLE_IMPRESSIONS", "Video views", "People who watch your video."],
        ["LEAD_GENERATION", "Lead generation", "Leads through a Reddit lead form."],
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
          nameField("Campaign name", "Festive sale · r/IndianFashion"),
          infoField("redditNote", "Create in Reddit Ads Manager", "Publishing new Reddit campaigns from Ashniva is not offered yet. Create them in Reddit Ads Manager; they sync here, where you can pause, resume and change budgets.", "warning"),
        ],
      },
      { id: "budget", title: "Budget", fields: budgetFields({ lifetime: false, help: "Daily budget. Reddit holds it on the campaign when campaign budget optimization is on, else on each ad group." }) },
      launchSection(),
    ],
  },
  adGroup: {
    label: "Ad group",
    sections: [
      {
        id: "details",
        title: "Ad group",
        fields: [
          nameField("Ad group name", "Fashion communities · India"),
          { key: "communities", type: "text", label: "Communities", placeholder: "r/IndianFashion, r/india", help: "Subreddits to target, separated by commas." },
        ],
      },
    ],
  },
  ad: () => ({
    label: "Ad",
    sections: [
      {
        id: "creative",
        title: "Promoted post",
        fields: [
          nameField("Ad name", "Festive edit post"),
          { key: "headline", type: "text", label: "Headline", required: true, maxLength: 300, help: "The post title people see in the feed." },
          urlField({ required: true }),
        ],
      },
    ],
  }),
  maxAdGroups: 10,
  maxAds: 20,
  previews: () => ["google_display"],
  apiCreatable: () => "Publishing new Reddit campaigns from Ashniva is not offered yet. Create them in Reddit Ads Manager; they sync here.",
};
