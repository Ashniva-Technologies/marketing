"use client";

import { PageHeader } from "@/components/app/page-header";
import { AuditCard, BulkCard, LinkBuilder, LinksTable, RulesCard } from "@/components/links/links-views";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

/** UTM link builder, short links and QR codes for offline ads. */
export default function LinksPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="Links & QR codes" description="Tagged links that follow your naming rules, short links that count clicks, and QR codes for posters, flyers and hoardings." />
      <Tabs defaultValue="builder" className="space-y-5">
        <div className="max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <TabsList>
          <TabsTrigger value="builder">Builder</TabsTrigger>
          <TabsTrigger value="links">Short links</TabsTrigger>
          <TabsTrigger value="qr">QR codes</TabsTrigger>
          <TabsTrigger value="check">Check ads</TabsTrigger>
          <TabsTrigger value="rules">Naming rules</TabsTrigger>
        </TabsList>
        </div>
        <TabsContent value="builder" className="space-y-6">
          <LinkBuilder />
          <BulkCard />
        </TabsContent>
        <TabsContent value="links"><LinksTable kind="LINK" /></TabsContent>
        <TabsContent value="qr"><LinksTable kind="QR" /></TabsContent>
        <TabsContent value="check"><AuditCard /></TabsContent>
        <TabsContent value="rules"><RulesCard /></TabsContent>
      </Tabs>
    </div>
  );
}
