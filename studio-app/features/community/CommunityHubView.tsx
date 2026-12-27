import { useMemo, useState } from "react";
import {
  ArrowLeft,
  AtSign,
  BadgeCheck,
  BookOpen,
  Building2,
  Check,
  Code2,
  Compass,
  Copy,
  FileCode2,
  GitFork,
  Globe,
  Layers,
  LogIn,
  Search,
  ShieldCheck,
  Star,
  Users,
} from "lucide-react";
import { HighlightedCodeView } from "@hiyelx/code-editor";
import { HiyelxLogoMark, studioButtonClass, StudioModalShell } from "@hiyelx/ui";
import {
  buildDeveloperProfile,
  getVisibleTeamsForUser,
  normalizeUsername,
  type CommunityLicense,
  type CommunityMachineFile,
  type CommunityMachinePackage,
  type LocationNode,
  type MachineComputeTarget,
  type MachineFleetRecord,
  type RegisteredEmailAccount,
  type UserProfile,
  type Workspace,
} from "@hiyelx/workspace-engine";

export type CommunitySubView =
  | { readonly kind: "explore" }
  | { readonly kind: "profile"; readonly username: string }
  | { readonly kind: "package"; readonly username: string; readonly slug: string };

type PackageDocTab = "readme" | "robot_yaml" | "environment_yaml" | "code" | "routes";

export function ForkCommunityMachineModal({
  open,
  pkg,
  workspaces,
  activeWorkspaceId,
  locations,
  currentUserId,
  authenticated,
  onClose,
  onRequireAuth,
  onConfirmFork,
}: {
  readonly open: boolean;
  readonly pkg: CommunityMachinePackage | null;
  readonly workspaces: readonly Workspace[];
  readonly activeWorkspaceId: string;
  readonly locations: readonly LocationNode[];
  readonly currentUserId: string | null;
  readonly authenticated: boolean;
  readonly onClose: () => void;
  readonly onRequireAuth?: () => void;
  readonly onConfirmFork: (
    pkg: CommunityMachinePackage,
    target: {
      readonly workspaceId: string;
      readonly locationId: string;
      readonly machineName: string;
      readonly computeTarget: MachineComputeTarget;
    },
  ) => void;
}) {
  const [workspaceId, setWorkspaceId] = useState(activeWorkspaceId);
  const [locationId, setLocationId] = useState("");
  const [machineName, setMachineName] = useState("");

  if (!open || !pkg) return null;

  const selectedWs =
    workspaces.find((w) => w.id === workspaceId) ??
    workspaces.find((w) => w.id === activeWorkspaceId) ??
    workspaces[0];
  const effectiveWsId = selectedWs?.id ?? activeWorkspaceId;
  const visibleTeams = selectedWs
    ? currentUserId && selectedWs.members.some((m) => m.userId === currentUserId)
      ? getVisibleTeamsForUser(currentUserId, selectedWs, locations)
      : locations.filter((l) => l.workspaceId === selectedWs.id && l.parentId === null)
    : [];
  const effectiveTeamId =
    visibleTeams.find((t) => t.id === locationId)?.id ?? visibleTeams[0]?.id ?? "";
  const effectiveName = machineName.trim() || `${pkg.name} (Fork)`;

  return (
    <StudioModalShell
      open={open}
      ariaLabel="Use Community Machine in New Project"
      title={`Fork ${pkg.ref}`}
      subtitle="Clones robot.yaml, environment.yaml, README, routes, and Python code into your Workspace."
      icon={<GitFork className="h-4 w-4" aria-hidden="true" />}
      closeLabel="Close fork machine modal"
      maxWidthClass="max-w-lg"
      onClose={onClose}
    >
      {!authenticated ? (
        <div className="space-y-4 p-6">
          <p className="text-xs leading-relaxed text-slate-600">
            Sign in or create a HIYELX account to fork{" "}
            <span className="font-mono font-semibold text-[#111317]">{pkg.ref}</span> directly into
            your Workspace and run it in 3D Operate or your IDE.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className={studioButtonClass("secondary", "sm")}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onRequireAuth?.();
              }}
              className={studioButtonClass("primary", "sm", "font-semibold")}
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              Sign In to Fork
            </button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!effectiveTeamId) return;
            onConfirmFork(pkg, {
              workspaceId: effectiveWsId,
              locationId: effectiveTeamId,
              machineName: effectiveName,
              computeTarget: "local-runtime",
            });
            setMachineName("");
            onClose();
          }}
          className="space-y-4 p-6"
        >
          <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3 text-xs">
            <div className="flex items-center justify-between gap-2 font-mono text-[10.5px]">
              <span className="font-semibold text-[#2563eb]">{pkg.ref}</span>
              <span className="text-slate-500">
                v{pkg.version} · {pkg.license}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-600">
              Bundled: robot.yaml · environment.yaml · README.md · {pkg.codeFiles.length} Python/project
              file(s) · {pkg.routes.length} route(s)
            </p>
          </div>

          <div>
            <label
              htmlFor="fork-machine-name"
              className="block text-[11px] font-semibold text-slate-700"
            >
              New Machine Name
            </label>
            <input
              id="fork-machine-name"
              type="text"
              value={machineName}
              onChange={(e) => setMachineName(e.target.value)}
              placeholder={`${pkg.name} (Fork)`}
              className="mt-1.5 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-2 text-xs text-[#111317] outline-none focus:border-[#111317] focus:bg-white"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="fork-target-workspace"
                className="flex items-center gap-1 text-[11px] font-semibold text-slate-700"
              >
                <Building2 className="h-3 w-3 text-slate-400" aria-hidden="true" />
                Target Workspace
              </label>
              <select
                id="fork-target-workspace"
                value={effectiveWsId}
                onChange={(e) => {
                  setWorkspaceId(e.target.value);
                  setLocationId("");
                }}
                className="mt-1.5 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-2 text-xs text-[#111317] outline-none focus:border-[#111317] focus:bg-white"
              >
                {workspaces.map((ws) => (
                  <option key={ws.id} value={ws.id}>
                    {ws.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="fork-target-team"
                className="flex items-center gap-1 text-[11px] font-semibold text-slate-700"
              >
                <Users className="h-3 w-3 text-slate-400" aria-hidden="true" />
                Target Team
              </label>
              <select
                id="fork-target-team"
                value={effectiveTeamId}
                onChange={(e) => setLocationId(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-2 text-xs text-[#111317] outline-none focus:border-[#111317] focus:bg-white"
              >
                {visibleTeams.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-[#eceef1] pt-4">
            <button
              type="button"
              onClick={onClose}
              className={studioButtonClass("secondary", "sm")}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!effectiveTeamId}
              className={studioButtonClass("primary", "sm", "font-semibold")}
            >
              <GitFork className="h-3.5 w-3.5" aria-hidden="true" />
              Create Project in Workspace
            </button>
          </div>
        </form>
      )}
    </StudioModalShell>
  );
}

export function PublishMachineModal({
  open,
  machine,
  publisher,
  robotYaml,
  environmentYaml,
  starterCodeFiles,
  onClose,
  onPublish,
}: {
  readonly open: boolean;
  readonly machine: MachineFleetRecord | null;
  readonly publisher: UserProfile | null;
  readonly robotYaml: string;
  readonly environmentYaml: string;
  readonly starterCodeFiles: readonly CommunityMachineFile[];
  readonly onClose: () => void;
  readonly onPublish: (payload: {
    readonly machineId: string;
    readonly name: string;
    readonly slug: string;
    readonly version: string;
    readonly license: CommunityLicense;
    readonly summary: string;
    readonly tags: readonly string[];
    readonly readmeMd: string;
  }) => void;
}) {
  const [name, setName] = useState(machine?.name ?? "");
  const [slug, setSlug] = useState(machine?.slug ?? "");
  const [version, setVersion] = useState("1.0.0");
  const [license, setLicense] = useState<CommunityLicense>("Apache-2.0");
  const [summary, setSummary] = useState(
    `Open-source HIYELX robot cell with verified robot.yaml, environment.yaml, and Python SDK program.`,
  );
  const [tagsRaw, setTagsRaw] = useState("open-robotics, sim-to-real, hiyelx-v2");
  const [readmeMd, setReadmeMd] = useState(
    `# ${machine?.name ?? "HIYELX Machine"}\n\nPublished to HIYELX Community with full \`robot.yaml\`, \`environment.yaml\`, and local-first Python SDK code.\n\n## Run Locally\n\`\`\`bash\nuv sync\nuv run python main.py\n\`\`\`\n`,
  );

  if (!open || !machine || !publisher) return null;

  const handle = normalizeUsername(publisher.username || publisher.fullName);
  const effectiveSlug =
    (slug.trim() || machine.slug)
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "robot-cell";

  return (
    <StudioModalShell
      open={open}
      ariaLabel="Publish Machine to HIYELX Community"
      title="Publish Machine to Community"
      subtitle={`Publishes an immutable versioned snapshot under @${handle}/${effectiveSlug}.`}
      icon={<Globe className="h-4 w-4 text-[#2563eb]" aria-hidden="true" />}
      closeLabel="Close publish machine modal"
      maxWidthClass="max-w-2xl"
      heightClass="max-h-[90vh]"
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onPublish({
            machineId: machine.id,
            name: name.trim() || machine.name,
            slug: effectiveSlug,
            version: version.trim() || "1.0.0",
            license,
            summary: summary.trim(),
            tags: tagsRaw
              .split(",")
              .map((t) => t.trim())
              .filter(Boolean),
            readmeMd,
          });
          onClose();
        }}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-950">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            Fail-Closed Secret Sanitizer Active
          </span>
          <span className="font-mono text-[10px] text-emerald-700">
            api-key.json, .env &amp; local tokens stripped automatically
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="publish-pkg-name"
              className="block text-[11px] font-semibold text-slate-700"
            >
              Public Title
            </label>
            <input
              id="publish-pkg-name"
              type="text"
              required
              value={name || machine.name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-2 text-xs text-[#111317] outline-none focus:border-[#111317] focus:bg-white"
            />
          </div>

          <div>
            <label
              htmlFor="publish-pkg-slug"
              className="block text-[11px] font-semibold text-slate-700"
            >
              Community Reference
            </label>
            <div className="mt-1 flex items-center overflow-hidden rounded-lg border border-[#d6dae0] bg-[#fafafa] focus-within:border-[#111317] focus-within:bg-white">
              <span className="border-r border-[#e2e5e9] bg-[#f4f5f6] px-2.5 py-2 font-mono text-[11px] text-[#2563eb]">
                @{handle}/
              </span>
              <input
                id="publish-pkg-slug"
                type="text"
                required
                value={slug || machine.slug}
                onChange={(e) => setSlug(e.target.value.toLowerCase())}
                className="min-w-0 flex-1 bg-transparent px-2.5 py-2 font-mono text-xs text-[#111317] outline-none"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label
              htmlFor="publish-pkg-version"
              className="block text-[11px] font-semibold text-slate-700"
            >
              Version
            </label>
            <input
              id="publish-pkg-version"
              type="text"
              required
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-1.5 font-mono text-xs text-[#111317]"
            />
          </div>
          <div>
            <label
              htmlFor="publish-pkg-license"
              className="block text-[11px] font-semibold text-slate-700"
            >
              Open-Source License
            </label>
            <select
              id="publish-pkg-license"
              value={license}
              onChange={(e) => setLicense(e.target.value as CommunityLicense)}
              className="mt-1 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-2.5 py-1.5 text-xs text-[#111317]"
            >
              <option value="Apache-2.0">Apache-2.0</option>
              <option value="MIT">MIT</option>
              <option value="BSD-3-Clause">BSD-3-Clause</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="publish-pkg-tags"
              className="block text-[11px] font-semibold text-slate-700"
            >
              Tags (comma-separated)
            </label>
            <input
              id="publish-pkg-tags"
              type="text"
              value={tagsRaw}
              onChange={(e) => setTagsRaw(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-1.5 font-mono text-xs text-[#111317]"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="publish-pkg-summary"
            className="block text-[11px] font-semibold text-slate-700"
          >
            Short Summary
          </label>
          <input
            id="publish-pkg-summary"
            type="text"
            required
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            className="mt-1 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-2 text-xs text-[#111317]"
          />
        </div>

        <div>
          <label
            htmlFor="publish-pkg-readme"
            className="block text-[11px] font-semibold text-slate-700"
          >
            Documentation (README.md)
          </label>
          <textarea
            id="publish-pkg-readme"
            rows={5}
            value={readmeMd}
            onChange={(e) => setReadmeMd(e.target.value)}
            className="mt-1 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] p-3 font-mono text-[11px] text-[#111317] outline-none focus:border-[#111317] focus:bg-white"
          />
        </div>

        <div className="rounded-lg border border-[#e2e5e9] bg-[#fafafa] p-3 font-mono text-[10px] text-slate-600">
          <p className="font-semibold text-[#111317]">Bundled Snapshot Artifacts:</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <span className="rounded border border-[#d6dae0] bg-white px-2 py-0.5">
              robot.yaml ({robotYaml.split("\n").length} lines)
            </span>
            <span className="rounded border border-[#d6dae0] bg-white px-2 py-0.5">
              environment.yaml ({environmentYaml.split("\n").length} lines)
            </span>
            <span className="rounded border border-[#d6dae0] bg-white px-2 py-0.5">README.md</span>
            {starterCodeFiles.map((f) => (
              <span key={f.path} className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-blue-700">
                {f.path}
              </span>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-[#eceef1] pt-4">
          <button
            type="button"
            onClick={onClose}
            className={studioButtonClass("secondary", "sm")}
          >
            Cancel
          </button>
          <button
            type="submit"
            className={studioButtonClass("primary", "sm", "font-semibold")}
          >
            <Globe className="h-3.5 w-3.5" aria-hidden="true" />
            Publish @{handle}/{effectiveSlug}
          </button>
        </div>
      </form>
    </StudioModalShell>
  );
}

export function CommunityHubView({
  subView,
  communityMachines,
  starredIds = [],
  registeredAccounts,
  activeProfile,
  workspaces,
  activeWorkspaceId,
  locations,
  authenticated,
  onChangeSubView,
  onToggleStar,
  onForkToWorkspace,
  onBackToWorkspace,
  onRequireAuth,
}: {
  readonly subView: CommunitySubView;
  readonly communityMachines: readonly CommunityMachinePackage[];
  readonly starredIds?: readonly string[];
  readonly registeredAccounts: readonly RegisteredEmailAccount[];
  readonly activeProfile: UserProfile | null;
  readonly workspaces: readonly Workspace[];
  readonly activeWorkspaceId: string;
  readonly locations: readonly LocationNode[];
  readonly authenticated: boolean;
  readonly onChangeSubView: (next: CommunitySubView) => void;
  readonly onToggleStar: (pkgId: string) => void;
  readonly onForkToWorkspace: (
    pkg: CommunityMachinePackage,
    target: {
      readonly workspaceId: string;
      readonly locationId: string;
      readonly machineName: string;
      readonly computeTarget: MachineComputeTarget;
    },
  ) => void;
  readonly onBackToWorkspace: () => void;
  readonly onRequireAuth?: () => void;
}) {
  const [search, setSearch] = useState("");
  const [archetypeFilter, setArchetypeFilter] = useState<"all" | "manipulator" | "mobile">("all");
  const [docTab, setDocTab] = useState<PackageDocTab>("readme");
  const [selectedCodeIdx, setSelectedCodeIdx] = useState(0);
  const [forkTargetPkg, setForkTargetPkg] = useState<CommunityMachinePackage | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);

  const filteredPackages = useMemo(() => {
    const q = search.trim().toLowerCase();
    return communityMachines.filter((pkg) => {
      if (archetypeFilter !== "all" && pkg.archetype !== archetypeFilter) return false;
      if (!q) return true;
      return (
        pkg.ref.toLowerCase().includes(q) ||
        pkg.name.toLowerCase().includes(q) ||
        pkg.summary.toLowerCase().includes(q) ||
        pkg.publisherUsername.toLowerCase().includes(q) ||
        pkg.tags.some((t) => t.includes(q))
      );
    });
  }, [archetypeFilter, communityMachines, search]);

  const activePackage =
    subView.kind === "package"
      ? (communityMachines.find(
          (p) =>
            p.publisherUsername.toLowerCase() === subView.username.toLowerCase() &&
            p.slug.toLowerCase() === subView.slug.toLowerCase(),
        ) ?? null)
      : null;

  const activeDeveloper =
    subView.kind === "profile"
      ? buildDeveloperProfile(
          subView.username,
          communityMachines,
          registeredAccounts,
          activeProfile,
        )
      : null;

  return (
    <section
      aria-label="HIYELX Community Hub"
      className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-[#f4f5f6] text-[#111317]"
    >
      {/* Top Public/Authenticated Community Navigation Strip */}
      {!authenticated && (
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-[#e2e5e9] bg-white px-6">
          <div className="flex items-center gap-2.5">
            <HiyelxLogoMark size={22} />
            <span className="text-xs font-semibold tracking-[0.06em]">HIYELX</span>
            <span className="text-slate-300">/</span>
            <span className="font-mono text-[11px] font-medium text-[#2563eb]">community</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRequireAuth}
              className={studioButtonClass("primary", "xs", "font-semibold")}
            >
              <LogIn className="h-3 w-3" aria-hidden="true" />
              Sign In / Create Account
            </button>
          </div>
        </header>
      )}

      <div className="mx-auto w-full max-w-[1140px] flex-1 space-y-6 px-8 py-7">
        {/* Breadcrumb & Navigation Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e5e9] pb-4">
          <div className="flex flex-wrap items-center gap-2">
            {authenticated && (
              <button
                type="button"
                onClick={onBackToWorkspace}
                className="inline-flex items-center gap-1 rounded-lg border border-[#d6dae0] bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-[#111317] hover:text-[#111317]"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Workspace
              </button>
            )}
            <button
              type="button"
              onClick={() => onChangeSubView({ kind: "explore" })}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                subView.kind === "explore"
                  ? "bg-[#111317] text-white"
                  : "border border-[#d6dae0] bg-white text-slate-700 hover:border-[#111317]"
              }`}
            >
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
              Community Hub
            </button>
            {activeProfile && (
              <button
                type="button"
                onClick={() =>
                  onChangeSubView({ kind: "profile", username: activeProfile.username })
                }
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-mono text-[11px] font-medium transition ${
                  subView.kind === "profile" &&
                  subView.username.toLowerCase() === activeProfile.username.toLowerCase()
                    ? "bg-[#2563eb] text-white"
                    : "border border-[#d6dae0] bg-white text-slate-700 hover:border-[#2563eb]"
                }`}
              >
                <AtSign className="h-3 w-3" aria-hidden="true" />
                {activeProfile.username}
              </button>
            )}
          </div>
          <span className="font-mono text-[10.5px] text-slate-500">
            {communityMachines.length} public open-source machine package
            {communityMachines.length === 1 ? "" : "s"}
          </span>
        </div>

        {/* SUBVIEW 1: EXPLORE COMMUNITY HUB */}
        {subView.kind === "explore" && (
          <>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-[#111317]">
                  Open Robotics Community Hub
                </h1>
                <p className="mt-1 text-xs text-slate-500">
                  Discover reproducible robots with full{" "}
                  <code className="font-mono text-[#111317]">robot.yaml</code>,{" "}
                  <code className="font-mono text-[#111317]">environment.yaml</code>, documentation,
                  and Python SDK programs. Fork any package into your Workspace in one click.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-60">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    aria-label="Search community machines"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search @user, SO-101, AMR..."
                    className="w-full rounded-lg border border-[#d6dae0] bg-white py-1.5 pr-3 pl-8 text-xs text-[#111317] outline-none focus:border-[#111317]"
                  />
                </div>
                <div className="inline-flex rounded-lg border border-[#e2e5e9] bg-white p-0.5 text-xs">
                  {(
                    [
                      { id: "all", label: "All" },
                      { id: "manipulator", label: "Manipulators" },
                      { id: "mobile", label: "Mobile" },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setArchetypeFilter(item.id)}
                      className={`rounded-md px-2.5 py-1 font-medium transition ${
                        archetypeFilter === item.id
                          ? "bg-[#111317] text-white"
                          : "text-slate-500 hover:text-[#111317]"
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {filteredPackages.map((pkg) => {
                const isStarred = starredIds.includes(pkg.id);
                return (
                  <article
                    key={pkg.id}
                    aria-label={`Community machine ${pkg.ref}`}
                    className="flex flex-col justify-between rounded-xl border border-[#e2e5e9] bg-white p-5 transition hover:border-[#111317]"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            onChangeSubView({ kind: "profile", username: pkg.publisherUsername })
                          }
                          className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#2563eb] hover:underline"
                        >
                          @{pkg.publisherUsername}
                          {pkg.verified && (
                            <BadgeCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                          )}
                        </button>
                        <div className="flex items-center gap-1.5 font-mono text-[10px] text-slate-500">
                          <span className="rounded bg-[#f4f5f6] px-1.5 py-0.5">v{pkg.version}</span>
                          <span className="rounded bg-[#f4f5f6] px-1.5 py-0.5">{pkg.license}</span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setDocTab("readme");
                          setSelectedCodeIdx(0);
                          onChangeSubView({
                            kind: "package",
                            username: pkg.publisherUsername,
                            slug: pkg.slug,
                          });
                        }}
                        className="mt-2 block text-left"
                      >
                        <h2 className="text-[15px] font-semibold text-[#111317] hover:text-[#2563eb]">
                          {pkg.name}
                        </h2>
                        <p className="mt-1 text-xs leading-relaxed text-slate-500">{pkg.summary}</p>
                      </button>

                      <div className="mt-3 flex flex-wrap gap-1.5 font-mono text-[9.5px]">
                        <span className="rounded border border-[#eceef1] bg-[#fafafa] px-1.5 py-0.5 text-slate-600">
                          {pkg.dofCount}-DOF · {pkg.simEngine === "mujoco" ? "Forge 500 Hz" : "Pulse 50 Hz"}
                        </span>
                        {pkg.tags.slice(0, 4).map((tag) => (
                          <span
                            key={tag}
                            className="rounded border border-[#eceef1] bg-[#fafafa] px-1.5 py-0.5 text-slate-500"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#eceef1] pt-3">
                      <div className="flex items-center gap-2 font-mono text-[10.5px] text-slate-500">
                        <button
                          type="button"
                          aria-label={`Star ${pkg.ref}`}
                          onClick={() => onToggleStar(pkg.id)}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 transition ${
                            isStarred
                              ? "border-amber-300 bg-amber-50 text-amber-800"
                              : "border-[#e2e5e9] bg-[#fafafa] hover:border-[#111317]"
                          }`}
                        >
                          <Star className="h-3 w-3" aria-hidden="true" />
                          {pkg.starsCount}
                        </button>
                        <span className="inline-flex items-center gap-1">
                          <GitFork className="h-3 w-3" aria-hidden="true" />
                          {pkg.forksCount}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setDocTab("readme");
                            setSelectedCodeIdx(0);
                            onChangeSubView({
                              kind: "package",
                              username: pkg.publisherUsername,
                              slug: pkg.slug,
                            });
                          }}
                          className={studioButtonClass("secondary", "xs")}
                        >
                          Inspect Docs &amp; Code
                        </button>
                        <button
                          type="button"
                          aria-label={`Use ${pkg.ref} in New Machine`}
                          onClick={() => setForkTargetPkg(pkg)}
                          className={studioButtonClass("primary", "xs", "font-semibold")}
                        >
                          <GitFork className="h-3 w-3" aria-hidden="true" />
                          Use in New Machine
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}

        {/* SUBVIEW 2: DEVELOPER PROFILE (`/@<username>`) */}
        {subView.kind === "profile" && activeDeveloper && (
          <div aria-label={`HIYELX Developer Profile @${activeDeveloper.username}`} className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#e2e5e9] bg-white p-6">
              <div className="flex items-center gap-4">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#111317] font-mono text-lg font-bold text-white">
                  {activeDeveloper.displayName.slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="text-xl font-semibold text-[#111317]">
                      {activeDeveloper.displayName}
                    </h1>
                    <span className="font-mono text-xs font-semibold text-[#2563eb]">
                      @{activeDeveloper.username}
                    </span>
                    {activeDeveloper.verified && (
                      <BadgeCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">{activeDeveloper.roleTitle}</p>
                  <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-slate-600">
                    {activeDeveloper.bio}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 font-mono text-xs">
                <div className="rounded-xl border border-[#eceef1] bg-[#fafafa] px-3.5 py-2 text-center">
                  <span className="block font-semibold text-[#111317]">
                    {activeDeveloper.publishedMachines.length}
                  </span>
                  <span className="text-[9.5px] text-slate-400 uppercase">Machines</span>
                </div>
                <div className="rounded-xl border border-[#eceef1] bg-[#fafafa] px-3.5 py-2 text-center">
                  <span className="block font-semibold text-[#111317]">
                    {activeDeveloper.totalStars}
                  </span>
                  <span className="text-[9.5px] text-slate-400 uppercase">Stars</span>
                </div>
                <div className="rounded-xl border border-[#eceef1] bg-[#fafafa] px-3.5 py-2 text-center">
                  <span className="block font-semibold text-[#111317]">
                    {activeDeveloper.totalForks}
                  </span>
                  <span className="text-[9.5px] text-slate-400 uppercase">Forks</span>
                </div>
              </div>
            </div>

            {activeDeveloper.publishedMachines.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#cbd0d8] bg-white p-10 text-center">
                <p className="text-sm font-semibold text-[#111317]">
                  @{activeDeveloper.username} hasn&apos;t published any machines yet.
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Open any Workspace machine&apos;s action menu (`⋯`) and click{" "}
                  <strong>Publish to Community</strong> to share its docs, YAML, and Python code here.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {activeDeveloper.publishedMachines.map((pkg) => (
                  <article
                    key={pkg.id}
                    className="flex flex-col justify-between rounded-xl border border-[#e2e5e9] bg-white p-5"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 font-mono text-[10.5px]">
                        <span className="font-semibold text-[#2563eb]">{pkg.ref}</span>
                        <span className="text-slate-400">
                          v{pkg.version} · {pkg.license}
                        </span>
                      </div>
                      <h2 className="mt-1.5 text-sm font-semibold text-[#111317]">{pkg.name}</h2>
                      <p className="mt-1 text-xs text-slate-500">{pkg.summary}</p>
                    </div>
                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#eceef1] pt-3">
                      <button
                        type="button"
                        onClick={() => {
                          setDocTab("readme");
                          onChangeSubView({
                            kind: "package",
                            username: pkg.publisherUsername,
                            slug: pkg.slug,
                          });
                        }}
                        className={studioButtonClass("secondary", "xs")}
                      >
                        Open Package
                      </button>
                      <button
                        type="button"
                        onClick={() => setForkTargetPkg(pkg)}
                        className={studioButtonClass("primary", "xs", "font-semibold")}
                      >
                        <GitFork className="h-3 w-3" aria-hidden="true" />
                        Use in New Machine
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {/* SUBVIEW 3: COMMUNITY MACHINE PACKAGE DETAIL (`/@<username>/<machine-slug>`) */}
        {subView.kind === "package" && activePackage && (
          <div aria-label={`Community Machine Package ${activePackage.ref}`} className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-[#e2e5e9] bg-white p-6">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                  <button
                    type="button"
                    onClick={() =>
                      onChangeSubView({
                        kind: "profile",
                        username: activePackage.publisherUsername,
                      })
                    }
                    className="font-semibold text-[#2563eb] hover:underline"
                  >
                    @{activePackage.publisherUsername}
                  </button>
                  <span className="text-slate-300">/</span>
                  <span className="font-semibold text-[#111317]">{activePackage.slug}</span>
                  <span className="rounded bg-[#f4f5f6] px-1.5 py-0.5 text-[10px] text-slate-600">
                    v{activePackage.version}
                  </span>
                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                    {activePackage.license}
                  </span>
                </div>
                <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[#111317]">
                  {activePackage.name}
                </h1>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  {activePackage.summary}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(`uv run hiyelx pull ${activePackage.ref}`);
                    setCopiedRef(true);
                    setTimeout(() => setCopiedRef(false), 1400);
                  }}
                  className={studioButtonClass("secondary", "sm", "font-mono text-[11px]")}
                >
                  {copiedRef ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {copiedRef ? "Copied CLI" : `hiyelx pull ${activePackage.ref}`}
                </button>
                <button
                  type="button"
                  onClick={() => onToggleStar(activePackage.id)}
                  className={studioButtonClass("secondary", "sm")}
                >
                  <Star className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                  {activePackage.starsCount}
                </button>
                <button
                  type="button"
                  aria-label="Use this machine in a new Workspace project"
                  onClick={() => setForkTargetPkg(activePackage)}
                  className={studioButtonClass("primary", "sm", "font-semibold")}
                >
                  <GitFork className="h-3.5 w-3.5" aria-hidden="true" />
                  Use in New Machine
                </button>
              </div>
            </div>

            {/* Package Artifacts Explorer Tabs */}
            <div className="overflow-hidden rounded-2xl border border-[#e2e5e9] bg-white">
              <div
                role="tablist"
                aria-label="Community machine artifacts"
                className="flex flex-wrap items-center gap-1 border-b border-[#e2e5e9] bg-[#fafafa] px-4 py-2"
              >
                {(
                  [
                    { id: "readme" as const, label: "README.md", icon: BookOpen },
                    { id: "robot_yaml" as const, label: "robot.yaml", icon: FileCode2 },
                    { id: "environment_yaml" as const, label: "environment.yaml", icon: Layers },
                    {
                      id: "code" as const,
                      label: `Python Code (${activePackage.codeFiles.length})`,
                      icon: Code2,
                    },
                    {
                      id: "routes" as const,
                      label: `Routes (${activePackage.routes.length})`,
                      icon: Compass,
                    },
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  const active = docTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setDocTab(t.id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                        active
                          ? "bg-[#111317] text-white"
                          : "text-slate-600 hover:bg-white hover:text-[#111317]"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      {t.label}
                    </button>
                  );
                })}
              </div>

              <div className="p-5">
                {docTab === "readme" && (
                  <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-700">
                    {activePackage.readmeMd}
                  </pre>
                )}

                {docTab === "robot_yaml" && (
                  <HighlightedCodeView
                    ariaLabel="Community robot.yaml preview"
                    language="yaml"
                    theme="light"
                    value={activePackage.robotYaml}
                  />
                )}

                {docTab === "environment_yaml" && (
                  <HighlightedCodeView
                    ariaLabel="Community environment.yaml preview"
                    language="yaml"
                    theme="light"
                    value={activePackage.environmentYaml}
                  />
                )}

                {docTab === "code" && (
                  <div className="space-y-3">
                    {activePackage.codeFiles.length === 0 ? (
                      <p className="text-xs text-slate-500">No starter Python files attached.</p>
                    ) : (
                      <>
                        <div className="flex flex-wrap gap-1.5">
                          {activePackage.codeFiles.map((file, idx) => (
                            <button
                              key={file.path}
                              type="button"
                              onClick={() => setSelectedCodeIdx(idx)}
                              className={`rounded-md border px-2.5 py-1 font-mono text-[11px] font-medium ${
                                idx === selectedCodeIdx
                                  ? "border-[#111317] bg-[#111317] text-white"
                                  : "border-[#e2e5e9] bg-[#fafafa] text-slate-700"
                              }`}
                            >
                              {file.path}
                            </button>
                          ))}
                        </div>
                        <HighlightedCodeView
                          ariaLabel="Community Python code preview"
                          language={
                            activePackage.codeFiles[selectedCodeIdx]?.language === "python"
                              ? "python"
                              : "yaml"
                          }
                          theme="light"
                          value={activePackage.codeFiles[selectedCodeIdx]?.content ?? ""}
                        />
                      </>
                    )}
                  </div>
                )}

                {docTab === "routes" && (
                  <div className="space-y-3">
                    {activePackage.routes.length === 0 ? (
                      <p className="text-xs text-slate-500">No saved motion routes bundled.</p>
                    ) : (
                      activePackage.routes.map((route) => (
                        <div
                          key={route.filename}
                          className="overflow-hidden rounded-xl border border-[#e2e5e9]"
                        >
                          <div className="border-b border-[#eceef1] bg-[#fafafa] px-3 py-1.5 font-mono text-[10.5px] font-semibold text-slate-600">
                            {route.name} · {route.filename}
                          </div>
                          <HighlightedCodeView
                            ariaLabel={`Route ${route.filename}`}
                            language="yaml"
                            theme="light"
                            value={route.yaml}
                          />
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      <ForkCommunityMachineModal
        open={forkTargetPkg !== null}
        pkg={forkTargetPkg}
        workspaces={workspaces}
        activeWorkspaceId={activeWorkspaceId}
        locations={locations}
        currentUserId={activeProfile?.userId ?? null}
        authenticated={authenticated}
        onClose={() => setForkTargetPkg(null)}
        {...(onRequireAuth ? { onRequireAuth } : {})}
        onConfirmFork={onForkToWorkspace}
      />
    </section>
  );
}
