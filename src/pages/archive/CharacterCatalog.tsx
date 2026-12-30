import { MessageSquare } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  ArchiveChipDivider,
  ArchiveToolbar,
} from "@/components/archive/ArchiveToolbar";
import { CharacterComments } from "@/components/archive/CharacterComments";
import { SidebarDetailLayout } from "@/components/layout/SidebarDetailLayout";
import { AssetImage } from "@/components/shared/AssetImage";
import { BetaBadge } from "@/components/shared/BetaBadge";
import { CharacterBadgeGroup } from "@/components/shared/CharacterBadgeGroup";
import { FilterChipGroup } from "@/components/shared/FilterChipGroup";
import { ItemIcon } from "@/components/shared/ItemIcon";
import { SegmentedTabs } from "@/components/shared/SegmentedTabs";
import { VirtualCollection } from "@/components/shared/VirtualCollection";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useCatalogResource } from "@/hooks/useCatalogResource";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useNearViewport } from "@/hooks/useNearViewport";
import { TRAILBLAZER_TERMS } from "@/i18n/gameTerms";
import { useI18n } from "@/i18n/I18nContext";
import { compareReleaseVersionsDescending } from "@/lib/game/releaseVersion";
import { formatGameText } from "@/lib/game/text";
import {
  filterArchiveItems,
  isArchiveSearchActive,
} from "@/lib/search/archiveFilters";
import { cn } from "@/lib/utils";
import {
  getLocalizedValue,
  loadCharacters,
  loadPropertyTables,
} from "@/providers/reference/catalog";
import type {
  CharacterDefinition,
  PropertyCatalog,
} from "@/providers/reference/types";
import { characterCatalogName } from "@/services/catalog/presentation";
import { CHARACTER_ARCHIVE_ID_PARAM } from "@/services/navigation/characterArchiveLink";
import { CatalogEmpty, CatalogFailure, CatalogLoading } from "./CatalogStatus";
import { CharacterBaseStats } from "./CharacterBaseStats";
import { CharacterCurrencyWarDetails } from "./CharacterCurrencyWarDetails";
import {
  CharacterExtendedDetails,
  characterExtendedSearchText,
} from "./CharacterExtendedDetails";
import type { CharacterDescriptionMode } from "./CharacterSkillCard";
import { CurrencyWarText, currencyWarSearchText } from "./CurrencyWarDetails";

async function loadCharacterArchiveData() {
  const [characters, propertyTables] = await Promise.all([
    loadCharacters(undefined, { includeCurrencyWar: true }),
    loadPropertyTables(),
  ]);
  return { characters, propertyTables };
}

export function CharacterCatalog() {
  const { t } = useI18n();
  const resource = useCatalogResource(loadCharacterArchiveData);
  const [query, setQuery] = useState("");
  const [paths, setPaths] = useState<Set<string>>(new Set());
  const [combatTypes, setCombatTypes] = useState<Set<string>>(new Set());
  const [rarities, setRarities] = useState<Set<number>>(new Set());
  const [descriptionMode, setDescriptionMode] =
    useState<CharacterDescriptionMode>("full");
  const [searchParams] = useSearchParams();
  const [selectedId, setSelectedId] = useState<string | null>(
    searchParams.get(CHARACTER_ARCHIVE_ID_PARAM)
  );
  const [mobileDetailOpen, setMobileDetailOpen] = useState(
    Boolean(searchParams.get(CHARACTER_ARCHIVE_ID_PARAM))
  );
  const searching = isArchiveSearchActive(query);
  const isDesktop = useMediaQuery("(min-width: 768px)");

  useEffect(() => {
    const linkedId = searchParams.get(CHARACTER_ARCHIVE_ID_PARAM);
    if (!linkedId || !resource.data?.characters.byId.has(linkedId)) return;
    setSelectedId(linkedId);
    setMobileDetailOpen(true);
  }, [searchParams, resource.data]);

  const searchIndex = useMemo(
    () =>
      new Map(
        resource.data?.characters.values.map((character) => [
          character.id,
          formatGameText(
            [
              ...(["en", "zh-CN"] as const).map((language) =>
                characterCatalogName(
                  character,
                  language,
                  TRAILBLAZER_TERMS[language]
                )
              ),
              currencyWarSearchText(character.description),
              characterExtendedSearchText(character),
              currencyWarSearchText(character.currency_war),
            ].join(" "),
            [],
            `${TRAILBLAZER_TERMS.en} ${TRAILBLAZER_TERMS["zh-CN"]}`
          ).toLocaleLowerCase(),
        ]) ?? []
      ),
    [resource.data]
  );

  const filtered = useMemo(
    () =>
      filterArchiveItems(
        resource.data?.characters.values ?? [],
        query,
        (character, needle) =>
          searchIndex.get(character.id)?.includes(needle.toLocaleLowerCase()) ??
          false,
        (character) =>
          (!paths.size || paths.has(character.path_id)) &&
          (!combatTypes.size || combatTypes.has(character.combat_type_id)) &&
          (!rarities.size || rarities.has(character.rarity))
      ).sort(
        (left, right) =>
          compareReleaseVersionsDescending(
            left.release_version,
            right.release_version
          ) ||
          right.rarity - left.rarity ||
          Number(right.id) - Number(left.id)
      ),
    [resource.data, query, searchIndex, paths, combatTypes, rarities]
  );

  useEffect(() => {
    // Preserve incoming deep links until the async catalog has actually loaded.
    if (!resource.data) return;
    if (selectedId && filtered.some((entry) => entry.id === selectedId)) return;
    // Phones open on the grid; only the desktop master-detail picks the first.
    const next = isDesktop ? (filtered[0]?.id ?? null) : null;
    if (next !== selectedId) setSelectedId(next);
  }, [filtered, selectedId, resource.data, isDesktop]);

  const header = (
    <ArchiveToolbar
      searchQuery={query}
      onSearchChange={setQuery}
      searchLabel={t("common.search")}
      searchPlaceholder={t("archive.search.characters")}
    >
      {resource.data && (
        <CharacterFilterChips
          propertyTables={resource.data.propertyTables}
          combatTypes={combatTypes}
          onCombatTypesChange={setCombatTypes}
          rarities={rarities}
          onRaritiesChange={setRarities}
          paths={paths}
          onPathsChange={setPaths}
          disabled={searching}
        />
      )}
    </ArchiveToolbar>
  );
  const layout = {
    className: "h-full min-h-0",
    header,
    onBack: () => setMobileDetailOpen(false),
    backLabel: t("archive.backToCharacters"),
    detailLabel: t("archive.characterDetails"),
  };
  if (!resource.data) {
    const status = resource.error ? (
      <CatalogFailure error={resource.error} />
    ) : (
      <CatalogLoading />
    );
    return (
      <SidebarDetailLayout
        {...layout}
        sidebar={status}
        mobileGrid={status}
        hasSelection={false}
      >
        {null}
      </SidebarDetailLayout>
    );
  }
  const { characters, propertyTables } = resource.data;
  const selected = selectedId ? characters.byId.get(selectedId) : undefined;
  const select = (id: string) => {
    setSelectedId(id);
    setMobileDetailOpen(true);
  };
  const empty = filtered.length === 0;
  return (
    <SidebarDetailLayout
      {...layout}
      sidebar={
        <section
          className="space-y-0.5"
          aria-label={t("archive.characterList")}
        >
          <p className="px-2 text-xs text-muted-foreground" aria-live="polite">
            {t(
              filtered.length === 1
                ? "archive.characterCountOne"
                : "archive.characterCount",
              { count: filtered.length }
            )}
          </p>
          {empty ? (
            <CatalogEmpty />
          ) : (
            <VirtualCollection
              items={filtered}
              getKey={(character) => character.id}
              gridClassName="grid gap-0.5"
            >
              {(character) => (
                <CharacterListRow
                  key={character.id}
                  character={character}
                  selected={character.id === selectedId}
                  propertyTables={propertyTables}
                  onSelect={() => select(character.id)}
                />
              )}
            </VirtualCollection>
          )}
        </section>
      }
      mobileGrid={
        <section aria-label={t("archive.characterList")}>
          {empty ? (
            <CatalogEmpty />
          ) : (
            <VirtualCollection
              className="p-2"
              items={filtered}
              getKey={(character) => character.id}
              gridClassName="grid grid-cols-[repeat(auto-fill,minmax(64px,1fr))] gap-2"
            >
              {(character) => (
                <CharacterGridTile
                  key={character.id}
                  character={character}
                  selected={character.id === selectedId}
                  onSelect={() => select(character.id)}
                />
              )}
            </VirtualCollection>
          )}
        </section>
      }
      hasSelection={mobileDetailOpen && Boolean(selected)}
    >
      {selected ? (
        <CharacterDetail
          key={selected.id}
          character={selected}
          propertyTables={propertyTables}
          descriptionMode={descriptionMode}
          onDescriptionModeChange={setDescriptionMode}
        />
      ) : null}
    </SidebarDetailLayout>
  );
}

function CharacterFilterChips({
  propertyTables,
  combatTypes,
  onCombatTypesChange,
  rarities,
  onRaritiesChange,
  paths,
  onPathsChange,
  disabled,
}: {
  propertyTables: PropertyCatalog;
  combatTypes: ReadonlySet<string>;
  onCombatTypesChange: (values: Set<string>) => void;
  rarities: ReadonlySet<number>;
  onRaritiesChange: (values: Set<number>) => void;
  paths: ReadonlySet<string>;
  onPathsChange: (values: Set<string>) => void;
  disabled: boolean;
}) {
  const { locale } = useI18n();
  const combatTypeName = (id: string) =>
    getLocalizedValue(propertyTables.combatTypeById.get(id)?.name, locale) ??
    id;
  const pathName = (id: string) =>
    formatGameText(
      getLocalizedValue(propertyTables.pathById.get(id)?.name, locale) ?? id
    );
  return (
    <>
      <FilterChipGroup
        options={propertyTables.combatTypes.map((entry) => entry.id)}
        selectedValues={combatTypes}
        onSelectedValuesChange={onCombatTypesChange}
        getKey={(id) => id}
        getTitle={combatTypeName}
        getLabel={(id) => (
          <span className="hidden sm:inline">{combatTypeName(id)}</span>
        )}
        getIcon={(id) => (
          <AssetImage
            kind="combat-type"
            id={id}
            sourcePath={propertyTables.combatTypeById.get(id)?.icon_path}
            alt=""
            className="h-4 w-4"
          />
        )}
        className="contents"
        disabled={disabled}
      />
      <ArchiveChipDivider />
      <FilterChipGroup
        options={[5, 4]}
        selectedValues={rarities}
        onSelectedValuesChange={onRaritiesChange}
        getKey={String}
        getLabel={(value) => `${value} ★`}
        className="contents"
        disabled={disabled}
      />
      <ArchiveChipDivider />
      {/* Nine Paths: icon chips keep the whole filter row on one line. */}
      <FilterChipGroup
        options={propertyTables.paths.map((entry) => entry.id)}
        selectedValues={paths}
        onSelectedValuesChange={onPathsChange}
        getKey={(id) => id}
        getTitle={pathName}
        getLabel={() => null}
        getIcon={(id) => (
          <AssetImage
            kind="path"
            id={id}
            sourcePath={propertyTables.pathById.get(id)?.icon_path}
            alt=""
            className="h-4 w-4"
          />
        )}
        className="contents"
        disabled={disabled}
      />
    </>
  );
}

function CharacterListRow({
  character,
  selected,
  propertyTables,
  onSelect,
}: {
  character: CharacterDefinition;
  selected: boolean;
  propertyTables: PropertyCatalog;
  onSelect: () => void;
}) {
  const { locale, t } = useI18n();
  const name = characterCatalogName(character, locale, t("terms.trailblazer"));
  const combat = propertyTables.combatTypeById.get(character.combat_type_id);
  return (
    <button
      type="button"
      data-character-id={character.id}
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        selected ? "bg-primary/15 ring-1 ring-primary/30" : "hover:bg-accent/50"
      )}
    >
      <ItemIcon
        kind="character"
        id={character.id}
        sourcePath={character.icon_path}
        alt={name}
        rarity={character.rarity}
        size="sm"
        className="shrink-0"
        imageClassName="object-cover object-top"
        cornerAsset={
          combat
            ? {
                kind: "combat-type",
                id: combat.id,
                sourcePath: combat.icon_path,
                alt: getLocalizedValue(combat.name, locale),
              }
            : undefined
        }
      />
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        <span className="truncate text-sm font-medium">{name}</span>
        <BetaBadge member="characters" id={character.id} />
      </span>
    </button>
  );
}

function CharacterGridTile({
  character,
  selected,
  onSelect,
}: {
  character: CharacterDefinition;
  selected: boolean;
  onSelect: () => void;
}) {
  const { ref, visible } = useNearViewport<HTMLButtonElement>();
  const { locale, t } = useI18n();
  const name = characterCatalogName(character, locale, t("terms.trailblazer"));
  return (
    <button
      ref={ref}
      type="button"
      data-character-id={character.id}
      aria-pressed={selected}
      onClick={onSelect}
      className="flex min-w-0 flex-col items-center gap-1 rounded-lg p-1 outline-hidden transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
    >
      {visible ? (
        <ItemIcon
          kind="character"
          id={character.id}
          sourcePath={character.icon_path}
          alt={name}
          rarity={character.rarity}
          size="sm"
          imageClassName="object-cover object-top"
        />
      ) : (
        <span className="h-[55px] w-12" />
      )}
      <span className="flex w-full min-w-0 items-center justify-center gap-1">
        <span className="min-w-0 truncate text-center text-xs text-foreground">
          {name}
        </span>
        <BetaBadge member="characters" id={character.id} />
      </span>
    </button>
  );
}

function CharacterDetail({
  character,
  propertyTables,
  descriptionMode,
  onDescriptionModeChange,
}: {
  character: CharacterDefinition;
  propertyTables: PropertyCatalog;
  descriptionMode: CharacterDescriptionMode;
  onDescriptionModeChange: (mode: CharacterDescriptionMode) => void;
}) {
  const { locale, t } = useI18n();
  const commentsTarget = useRef<HTMLDivElement>(null);
  const name = characterCatalogName(character, locale, t("terms.trailblazer"));
  return (
    <aside data-testid="character-detail">
      <Card className="bg-gradient-card">
        <CardContent className="space-y-4 px-3 py-4 md:space-y-6 md:px-6 md:py-6">
          <div className="flex flex-col gap-4 min-[1920px]:flex-row min-[1920px]:items-start min-[1920px]:justify-between">
            <div className="flex min-w-0 items-center gap-4">
              <ItemIcon
                kind="character"
                id={character.id}
                sourcePath={character.icon_path}
                alt={name}
                rarity={character.rarity}
                size="xl"
                className="shrink-0"
                imageClassName="object-cover object-top"
              />
              <div className="min-w-0 space-y-2">
                <h2 className="text-xl font-bold md:text-2xl">{name}</h2>
                <div className="flex flex-wrap items-center gap-2">
                  <CharacterBadgeGroup
                    character={character}
                    properties={propertyTables}
                  />
                  <BetaBadge member="characters" id={character.id} />
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={() => {
                  const target = commentsTarget.current;
                  if (!target) return;
                  target.focus({ preventScroll: true });
                  target.scrollIntoView({
                    block: "start",
                    behavior: window.matchMedia(
                      "(prefers-reduced-motion: reduce)"
                    ).matches
                      ? "auto"
                      : "smooth",
                  });
                }}
              >
                <MessageSquare className="size-4" />
                {t("community.discussion")}
              </Button>
            </div>
            <div className="min-[1920px]:w-[32rem] min-[1920px]:shrink-0">
              <CharacterBaseStats character={character} />
            </div>
          </div>
          <CurrencyWarText
            text={character.description}
            className="px-1 text-muted-foreground"
          />
          <CharacterExtendedDetails
            character={character}
            propertyTables={propertyTables}
            descriptionMode={descriptionMode}
            skillsAction={
              <SegmentedTabs
                size="sm"
                label={t("archive.descriptionMode")}
                value={descriptionMode}
                onValueChange={onDescriptionModeChange}
                items={[
                  { value: "short", label: t("archive.descriptionShort") },
                  { value: "full", label: t("archive.descriptionFull") },
                ]}
              />
            }
          />
          {character.currency_war.length > 0 && (
            <CharacterCurrencyWarDetails
              variants={character.currency_war}
              characterSkills={[
                ...character.skills,
                ...character.servants.flatMap((servant) => servant.skills),
              ]}
              properties={propertyTables}
              descriptionMode={descriptionMode}
            />
          )}
          <div ref={commentsTarget} tabIndex={-1} className="scroll-mt-4">
            <CharacterComments key={character.id} characterId={character.id} />
          </div>
        </CardContent>
      </Card>
    </aside>
  );
}
