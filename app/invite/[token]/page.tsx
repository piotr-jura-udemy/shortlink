import Link from "next/link";
import { connection } from "next/server";
import { InviteAcceptCard } from "@/components/teams/invite-accept-card";
import { getInvitePreview } from "@/lib/team-invite-queries";
import { getSession } from "@/lib/session";

/** Invite expiry and session must resolve before the accept card streams. */
export const instant = false;

export default async function InvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  await connection();
  const { token } = await params;
  const [preview, session] = await Promise.all([
    getInvitePreview(token),
    getSession(),
  ]);

  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12 sm:px-6">
      <div className="mb-8">
        <Link
          href="/"
          className="font-display text-2xl font-semibold tracking-tight text-foreground transition-opacity hover:opacity-70"
        >
          shortlink
        </Link>
      </div>
      <InviteAcceptCard
        preview={preview}
        sessionEmail={session?.user.email ?? null}
      />
    </div>
  );
}
