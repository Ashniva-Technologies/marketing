/** AI campaign agent ("Ashniva"): brief → questions → plan → drafts → review → launch. Plan: docs/plans/ai-campaign-agent.md. */
export * from "./infra";
export * from "./fill-from-spec";
export { briefFromRules, cleanBrief, detectLanguage, mergeBriefs, parseAge, parseBrief, parseBudget, parseDates, parseDestination, parseGender, parseGoal, parsePlatforms, parseUrl, type BriefContext, type ParsedBrief } from "./brief";
export * from "./questions";
export { allocateAmounts, budgetLabel, detectSpecialCategories, forecastFrom, locationGroups, minDailyIn, planCampaign, platformHistory, setupFor, type PlatformHistory, type SpecialCategory } from "./plan";
export { aiFieldsOf, autoFix, buildPlatformDraft, pickLibraryImage, resolveInterests, resolvePlaces, reviewOf } from "./build";
export { draftBudget, launchRunDrafts } from "./launch";
export * from "./runs";
