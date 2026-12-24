-- Money kept from a lead after refunds, as the CRM's billing reports it. Lead ROI uses it instead of the booked value.
ALTER TABLE "leads"
  ADD COLUMN "refundedAmount" DECIMAL(14,2),
  ADD COLUMN "refundPending" DECIMAL(14,2),
  ADD COLUMN "netCollections" DECIMAL(14,2);
