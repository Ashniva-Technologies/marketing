CREATE TABLE "overview_layouts" (
    "userId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "cards" TEXT[],
    "graph" TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "overview_layouts_pkey" PRIMARY KEY ("userId","workspaceId","scope")
);

ALTER TABLE "overview_layouts" ADD CONSTRAINT "overview_layouts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "overview_layouts" ADD CONSTRAINT "overview_layouts_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
