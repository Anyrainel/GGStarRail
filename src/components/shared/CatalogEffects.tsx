import { useI18n } from "@/i18n/I18nContext";
import { formatGameText } from "@/lib/game/text";
import { formatGameTextVariants } from "@/lib/game/textVariants";
import type {
  LightConeDefinition,
  RelicSetDefinition,
} from "@/providers/reference/types";
import { groupLightConeEffects } from "@/services/catalog/lightConeEffects";
import { localizedName } from "@/services/catalog/presentation";

/** The same authored effect text in catalog tooltips and build comparisons. */
export function LightConeEffects({ cone }: { cone: LightConeDefinition }) {
  const { locale, t } = useI18n();
  return [...groupLightConeEffects(cone, locale)].map(([key, group]) => (
    <section
      key={key}
      className="space-y-1 border-t border-border pt-2 text-sm"
    >
      <h4 className="font-semibold">
        {formatGameText(group.name, [], t("terms.trailblazer"))}
      </h4>
      <p className="whitespace-pre-line leading-relaxed">
        {formatGameTextVariants(
          group.description,
          group.levels,
          t("terms.trailblazer")
        )}
      </p>
    </section>
  ));
}

export function RelicSetEffects({
  set,
  showName = false,
  pieces,
}: {
  set: RelicSetDefinition;
  showName?: boolean;
  /** A candidate plan shows only the bonuses it activates. */
  pieces?: number;
}) {
  const { locale, t } = useI18n();
  return (
    <section className="space-y-2 border-t border-border pt-2 text-sm">
      {showName && (
        <h4 className="font-semibold">
          {localizedName(set.name, locale, set.id)}
        </h4>
      )}
      {set.bonuses
        .filter(
          (bonus) => pieces === undefined || bonus.required_pieces <= pieces
        )
        .map((bonus) => (
          <p key={bonus.required_pieces} className="leading-relaxed">
            <span className="mr-1 font-semibold text-primary">
              {t("archive.setPieces", { value: bonus.required_pieces })}
            </span>
            {formatGameText(
              localizedName(bonus.description, locale, ""),
              bonus.parameters,
              t("terms.trailblazer")
            )}
          </p>
        ))}
    </section>
  );
}
