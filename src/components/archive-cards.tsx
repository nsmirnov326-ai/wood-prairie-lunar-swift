import { iconPath, type PaperIcon } from "@/components/paper-mark";
import type { ArchiveCard } from "@/lib/archive/map";
import type { TextPart } from "@/lib/archive/query";

function Snip({ parts }: { parts: TextPart[] }) {
  return parts.map((part, index) =>
    part.mark ? <mark key={index}>{part.text}</mark> : <span key={index}>{part.text}</span>,
  );
}

function Tile({ color, image, icon }: { color: string; image: string | null; icon: PaperIcon }) {
  return (
    <span className="tile" style={{ ["--c" as string]: color, overflow: "hidden" }}>
      {image ? (
        <img src={image} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      ) : (
        <svg className="i" viewBox="0 0 24 24" fillRule="evenodd" aria-hidden="true">
          <path d={iconPath(icon)} />
        </svg>
      )}
    </span>
  );
}

export function ArchiveCards({ items }: { items: ArchiveCard[] }) {
  return items.map((item) => {
    const blurb = item.snippetParts.length
      ? item.snippetParts
      : item.leadParts.some((part) => part.mark)
        ? item.leadParts
        : null;
    return (
      <a className="it" href={item.href} key={item.id}>
        <Tile color={item.color} image={item.image} icon={item.icon} />
        <span>
          <span className="rub">
            {item.kicker}
            {item.when ? `, ${item.when}` : ""}
          </span>
          <h3>
            {item.titleParts.some((part) => part.mark) ? <Snip parts={item.titleParts} /> : item.title}
          </h3>
          {blurb ? (
            <span className="mt">
              <Snip parts={blurb} />
            </span>
          ) : item.lead ? (
            <span className="mt">{item.lead}</span>
          ) : null}
          {item.also ? <span className="mt">{item.also}</span> : null}
        </span>
      </a>
    );
  });
}
