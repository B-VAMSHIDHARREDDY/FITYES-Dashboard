"""Demo partner projects for the Deals board (sample-data mode), shaped like the real Asana portfolio.

All people, addresses and numbers are made up. The field names, options and colours copy the two Asana
project templates in use, so the sample board behaves like the real one:

  * new template: tasks sit in one section and are sorted by `Bereich` + `Status - <Bereich>`;
  * old template: tasks are sorted by `Art`, `Status - Aufgabe` / `Status - Immobilie` and real sections.

Saved as JSON only (app/sample/asana_partners_sample.json), never in the database. Regenerate with:
    python -m scripts.sample_partner_board
"""

from __future__ import annotations

import random
from datetime import UTC, date, datetime, timedelta

from sqlalchemy.orm import Session

from app.db import asana_store
from app.models.asana import AsanaField, PartnerComment, PartnerProject, PartnerTask

# ---------------------------------------------------------------- field definitions (as in Asana)
BEREICH = [("Dein Start", "green"), ("Immobilie", "red"), ("Finanzierung & Leasing", "orange"), ("Umbau", "yellow-orange"),
           ("Studio Daten", "yellow"), ("Eröffnung", "yellow-green"), ("Livebetrieb", "blue-green")]
STATUS = {
    "Immobilie": [("Vorbereitung & Suche", "green"), ("Gefundene Immobilie", "red"), ("Studio Übernahme", "orange"),
                  ("Angefragt", "yellow-orange"), ("Besichtigung", "yellow-green"),
                  ("Besichtigung abgeschlossen", "blue-green"), ("Umbaukosten angefragt", "aqua"),
                  ("Vertrag in Verhandlung", "blue"), ("Vertragsentwurf erhalten", "indigo"),
                  ("Mietvertrag unter Vorbehalt unterschrieben", "purple"), ("Mietvertrag unterschrieben", "magenta"),
                  ("Immobilie Lost", "hot-pink")],
    "Finanzierung & Leasing": [("Finanzierungsberatung gestartet", "green"),
                               ("Businessplan & Zahlenwerk in Erstellung", "red"),
                               ("Bei Bank und Geräteleasing eingereicht", "orange"),
                               ("Finanzierung genehmigt", "yellow-orange"), ("Auszahlung", "yellow")],
    "Umbau": [("Planung & Genehmigung", "green"), ("Vorbereitung Geräteangebot & Grundriss", "red"),
              ("Design & Konzept", "orange"), ("Technik & Ausstattung", "yellow-orange"),
              ("Bauabnahme & Übergabe", "yellow")],
    "Eröffnung": [("Studiobetrieb organisieren", "green"), ("Vorverkauf", "red"),
                  ("Endspurt vor der Eröffnung", "orange"), ("Qualitätsmanagement", "yellow-orange")],
    "Livebetrieb": [("Kampagnen (Zentrale)", "green"), ("Vertrieb & Mitgliedergewinnung", "red"),
                    ("Mitgliederbindung & Community", "orange"), ("Betrieb & Wartung", "yellow-orange"),
                    ("Reporting & Controlling", "yellow"), ("Individuelle Aufgaben", "yellow-green")],
}
AKTION = [("Deine Aufgabe", "green"), ("Noch nicht begonnen", "red")]
ART = [("Info", "yellow-orange"), ("Aufgabe - Partner", "green"), ("Aufgabe FITYES", "yellow-green"),
       ("Immobilie", "cool-gray"), ("Startaufgabe", "pink")]
STATUS_AUFGABE = [("Deine Aufgabe", "green"), ("In Bearbeitung", "orange"), ("Noch nicht begonnen", "red")]
STATUS_IMMO_OLD = [("Gefundene Immobilie", "red"), ("Angefragt", "orange"), ("Besichtigung", "yellow-green"),
                   ("Besichtigung abgeschlossen", "blue-green"), ("Umbaukosten angefragt", "purple"),
                   ("Vertrag in Verhandlung", "yellow-orange"), ("Vertragsentwurf erhalten", "yellow"),
                   ("Mietvertrag unterschrieben", "green"), ("Immobilie Lost", "hot-pink")]

F = {  # sample field gids
    "Bereich": "s-bereich", "Aktion nötig?": "s-aktion", "Art": "s-art", "Status - Aufgabe": "s-st-aufgabe",
    "Status - Immobilie (alt)": "s-st-immo-alt", "Studio Adresse": "s-adresse", "QM-Fläche": "s-qm",
    "Kaltmiete (mtl.)": "s-miete", "Preis pro QM (Kaltmiete)": "s-ppqm", "Finanzierungssumme (€)": "s-fin",
    "Tag der Eröffnung": "s-eroeffnung", "Umbaukosten": "s-umbau", "Mietfreie Monate": "s-mietfrei",
    "Nebenkosten pro QM (mtl.)": "s-nk", "7min-Potential": "s-pot7", "10min-Potential": "s-pot10",
    "15min-Potential": "s-pot15",
    **{f"Status - {area}": f"s-st-{i}" for i, area in enumerate(STATUS)},
}


def _defs() -> list[AsanaField]:
    def enum(gid: str, name: str, opts: list[tuple[str, str]]) -> AsanaField:
        return AsanaField(gid=gid, name=name, type="enum", options=[{"name": n, "color": c} for n, c in opts])

    out = [enum(F["Bereich"], "Bereich", BEREICH), enum(F["Aktion nötig?"], "Aktion nötig?", AKTION),
           enum(F["Art"], "Art", ART), enum(F["Status - Aufgabe"], "Status - Aufgabe", STATUS_AUFGABE),
           enum(F["Status - Immobilie (alt)"], "Status - Immobilie", STATUS_IMMO_OLD)]
    out += [enum(F[f"Status - {a}"], f"Status - {a}", opts) for a, opts in STATUS.items()]
    out += [AsanaField(gid=F[n], name=n, type=t, options=None) for n, t in [
        ("Studio Adresse", "text"), ("QM-Fläche", "number"), ("Kaltmiete (mtl.)", "number"),
        ("Preis pro QM (Kaltmiete)", "number"), ("Finanzierungssumme (€)", "number"), ("Tag der Eröffnung", "date"),
        ("Umbaukosten", "number"), ("Mietfreie Monate", "number"), ("Nebenkosten pro QM (mtl.)", "number"),
        ("7min-Potential", "number"), ("10min-Potential", "number"), ("15min-Potential", "number")]]
    return out


def _enum_value(name: str, value: str, opts: list[tuple[str, str]], gid: str | None = None) -> dict:
    return {"gid": gid or F[name], "name": name, "type": "enum", "value": value, "color": dict(opts)[value]}


def _plain(name: str, value: str, kind: str = "text") -> dict:
    return {"gid": F[name], "name": name, "type": kind, "value": value, "color": None}


# ---------------------------------------------------------------- task templates
# (Bereich, task name, Status - <Bereich> value or None, Aktion nötig?, description)
WELCOME = ("Willkommen bei FITYES! In diesem Projekt findest du alle Schritte bis zur Eröffnung deines Studios.\n\n"
           "So arbeiten wir zusammen:\n"
           "• Fragen zu einer Aufgabe? Kommentiere direkt in Asana und markiere deinen Partner-Betreuer.\n"
           "• Alle 7–10 Tage gibt es einen kurzen Abstimmungs-Call.\n"
           "• Wir antworten in der Regel innerhalb von 24 Stunden.")
NEW_TEMPLATE: list[tuple[str, str, str | None, str | None, str | None]] = [
    ("Dein Start", "Hier starten – So funktioniert ASANA! 🚀", None, "Deine Aufgabe", WELCOME),
    ("Dein Start", "Prozessübersicht & Meilensteine", None, "Deine Aufgabe",
     "Überblick über alle Phasen: Immobilie → Finanzierung → Umbau → Eröffnung → Livebetrieb."),
    ("Dein Start", "Kommunikationsregeln & Erreichbarkeit", None, None, None),
    ("Dein Start", "Partner-Profil vervollständigen", None, "Deine Aufgabe", None),
    ("Dein Start", "Kick-off-Termin vereinbaren", None, "Noch nicht begonnen", None),
    ("Immobilie", "Inserat auf eBay Kleinanzeigen, Facebook & lokal schalten", "Vorbereitung & Suche", "Deine Aufgabe",
     "Nutze die Mustertexte aus dem Info-Ordner und schalte das Gesuch in mindestens drei Kanälen."),
    ("Immobilie", "Immobilie Extra-Turbo", "Vorbereitung & Suche", None, None),
    ("Immobilie", "Deine persönliche WhiteSpot-Liste", "Vorbereitung & Suche", "Deine Aufgabe",
     "Die WhiteSpot-Liste zeigt Orte ohne Studio im 10-Minuten-Radius. Prüfe sie und markiere deine Favoriten."),
    ("Immobilie", "FITYES – FairPlay & Gebietsschutz", "Vorbereitung & Suche", None, None),
    ("Immobilie", "Standort finden & bewerten", "Vorbereitung & Suche", "Deine Aufgabe", None),
    ("Immobilie", "KI-Prompt zur Immobilien-Suche", "Vorbereitung & Suche", None, None),
    ("Immobilie", "Standort einreichen", "Gefundene Immobilie", "Deine Aufgabe", None),
    ("Immobilie", "Konkrete Ermittlung der Immobilien-Adresse (KI-Prompt)", "Gefundene Immobilie", None, None),
    ("Immobilie", "Individuelles Konzept für Vermieter/Makler + Mustertext", "Gefundene Immobilie", None, None),
    ("Immobilie", "Fitnessstudio-Übernahme prüfen", "Studio Übernahme", None, None),
    ("Immobilie", "Formular-Link für/nach Besichtigung", "Besichtigung", None, None),
    ("Immobilie", "Videos richtig aufnehmen", "Besichtigung", None, None),
    ("Immobilie", "Vorbereitung Besichtigungstermin", "Besichtigung", "Deine Aufgabe", None),
    ("Immobilie", "Deckenhöhe/Statik-Check", "Besichtigung abgeschlossen", None, None),
    ("Immobilie", "Vorab-Klärung Genehmigungsfähigkeit (Bebauungsplan/Gewerbegebiet)", "Besichtigung abgeschlossen",
     None, None),
    ("Immobilie", "Geräteplanung & Angebot beauftragen", "Vertrag in Verhandlung", None, None),
    ("Immobilie", "Kriterien zum Mietvertrag", "Vertrag in Verhandlung", None, None),
    ("Immobilie", "Rechtliche Prüfung des Mietvertrags", "Vertragsentwurf erhalten", None, None),
    ("Immobilie", "Überblick finaler Mietkonditionen", "Mietvertrag unter Vorbehalt unterschrieben", None, None),
    ("Immobilie", "Übergabeprotokoll bei Schlüsselübergabe", "Mietvertrag unterschrieben", None, None),
    ("Finanzierung & Leasing", "Finanzierungsberatung starten", "Finanzierungsberatung gestartet", "Deine Aufgabe", None),
    ("Finanzierung & Leasing", "Businessplan erstellen", "Businessplan & Zahlenwerk in Erstellung", None,
     "Vorlage im Info-Ordner nutzen. Umsatzplanung bitte mit dem Partner-Betreuer abstimmen."),
    ("Finanzierung & Leasing", "Rentabilitätsvorschau & Zahlenwerk", "Businessplan & Zahlenwerk in Erstellung", None, None),
    ("Finanzierung & Leasing", "Unterlagen bei Bank einreichen", "Bei Bank und Geräteleasing eingereicht", None, None),
    ("Finanzierung & Leasing", "Geräteleasing beantragen", "Bei Bank und Geräteleasing eingereicht", None, None),
    ("Finanzierung & Leasing", "Finanzierungszusage ablegen", "Finanzierung genehmigt", None, None),
    ("Umbau", "Bauantrag / Nutzungsänderung", "Planung & Genehmigung", None, None),
    ("Umbau", "Geräteangebot & Grundriss vorbereiten", "Vorbereitung Geräteangebot & Grundriss", None, None),
    ("Umbau", "Design- & Farbkonzept", "Design & Konzept", None, None),
    ("Umbau", "Lüftung, Elektro & Sanitär beauftragen", "Technik & Ausstattung", None, None),
    ("Umbau", "Bauabnahme & Übergabe", "Bauabnahme & Übergabe", None, None),
    ("Eröffnung", "Vorverkaufsstart planen", "Vorverkauf", None, None),
    ("Eröffnung", "Social-Media-Kampagne Vorverkauf", "Vorverkauf", None, None),
    ("Eröffnung", "Personal einstellen & schulen", "Studiobetrieb organisieren", None, None),
    ("Eröffnung", "Studiosoftware einrichten", "Studiobetrieb organisieren", None, None),
    ("Eröffnung", "Eröffnungsevent organisieren", "Endspurt vor der Eröffnung", None, None),
    ("Eröffnung", "Qualitäts-Check vor Eröffnung", "Qualitätsmanagement", None, None),
    ("Livebetrieb", "Monatliche Kampagne übernehmen", "Kampagnen (Zentrale)", None, None),
    ("Livebetrieb", "Mitglieder-Reporting", "Reporting & Controlling", None, None),
]
AREA_ORDER = ["Dein Start", "Immobilie", "Finanzierung & Leasing", "Umbau", "Eröffnung", "Livebetrieb"]

OLD_TEMPLATE: list[tuple[str, str, str, str]] = [  # (section, task, Art, Status - Aufgabe)
    ("🚀 DEINE Aufgaben", "Hier starten – So funktioniert ASANA! 🚀", "Startaufgabe", "Deine Aufgabe"),
    ("🚀 DEINE Aufgaben", "Prozessübersicht & Meilensteine", "Info", "Deine Aufgabe"),
    ("🚀 DEINE Aufgaben", "Partner-Fragebogen ausfüllen", "Aufgabe - Partner", "Deine Aufgabe"),
    ("🏠 Immobilien", "Immobiliensuche starten (KI-Prompt)", "Immobilie", "In Bearbeitung"),
    ("🏠 Immobilien", "Konkrete Adresse ermitteln", "Immobilie", "Noch nicht begonnen"),
    ("🏦 Finanzierung", "Finanzierungsgespräch vorbereiten", "Aufgabe - Partner", "Noch nicht begonnen"),
    ("🏦 Finanzierung", "Bankunterlagen zusammenstellen", "Aufgabe - Partner", "Noch nicht begonnen"),
    ("✍️ Firmengründung", "Rechtsform wählen & Gesellschaft gründen", "Aufgabe - Partner", "Noch nicht begonnen"),
    ("✍️ Firmengründung", "Gewerbeanmeldung", "Aufgabe FITYES", "Noch nicht begonnen"),
    ("🛠️ Vorbereitung", "Studiosoftware auswählen", "Aufgabe FITYES", "Noch nicht begonnen"),
    ("🛠️ Vorbereitung", "Gerätepark & Leasing planen", "Aufgabe FITYES", "Noch nicht begonnen"),
]

# Comment threads (German, as in Asana; English in frontend/src/features/deals/partners/glossary.ts).
COMMENTS_BETREUER = [
    "Bitte lade das Exposé hier hoch, dann prüfen wir die Fläche.",
    "Ich habe beim Makler nachgefragt und warte auf Rückmeldung.",
    "Besichtigungstermin ist bestätigt. Bitte nimm Videos von allen Räumen auf.",
    "Der Mietvertragsentwurf ist da – ich schicke ihn heute zur rechtlichen Prüfung.",
    "Kannst du die Unterlagen bis Freitag einreichen?",
    "Danke! Ich habe die Aufgabe aktualisiert.",
    "Die Bank braucht noch die BWA und den Businessplan.",
    "Lass uns das im nächsten Abstimmungs-Call besprechen.",
    "Die Umbaukosten-Schätzung liegt vor, Details im Anhang.",
]
COMMENTS_PARTNER = [
    "Ich habe zwei neue Objekte gefunden, die Links schicke ich gleich.",
    "Die Besichtigung lief gut, die Deckenhöhe passt.",
    "Der Vermieter bietet drei mietfreie Monate an.",
    "Unterlagen sind hochgeladen.",
    "Kurze Frage: Brauchen wir für die Fläche eine Nutzungsänderung?",
    "Ich bin nächste Woche im Urlaub, danach geht es weiter.",
    "Das Angebot für die Geräte ist angekommen.",
    "Der Makler hat noch eine größere Fläche im selben Gebäude.",
]

PARTNERS = ["Lena Hartwig", "Tobias Engel", "Mira & Jan Kowalski", "Sebastian Roth", "Aylin Demir",
            "Philipp Brandt", "Nora Seidel", "Kevin & Dennis Albers", "Jana Pohl", "Marco Lindqvist"]
BETREUER = ["Sina Albrecht", "Tobias Krämer", "Lena Vogt"]
CITIES = [("Leipzig", "Sachsen", "Nord-Ost"), ("Freiburg", "Baden-Württemberg", "Süd-West"),
          ("Bielefeld", "NRW", "West"), ("Regensburg", "Bayern", "Süd-Ost"), ("Kassel", "Hessen", "Mitte"),
          ("Rostock", "Mecklenburg-Vorpommern", "Nord-Ost"), ("Saarbrücken", "Saarland", "Süd-West"),
          ("Oldenburg", "Niedersachsen", "Nord"), ("Erfurt", "Thüringen", "Mitte"), ("Augsburg", "Bayern", "Süd-Ost")]
STREETS = ["Gewerbepark", "Industriestraße", "Am Bahnhof", "Hauptstraße", "Marktplatz", "Werkstraße", "Ringstraße"]
# Index into AREA_ORDER of the phase each partner is in; areas before it are done. Last two use the old template.
PROGRESS = [1, 1, 1, 2, 1, 3, 2, 4, None, None]


def seed_partner_board(db: Session, today: date, now: datetime | None = None) -> None:
    r = random.Random(11)  # own generator: the rest of the demo dataset stays unchanged
    now = now or datetime.now(UTC)
    db.add_all(_defs())
    db.flush()
    for n, partner in enumerate(PARTNERS):
        city, land, cluster = CITIES[n]
        betreuer = BETREUER[n % len(BETREUER)]
        started = today - timedelta(days=r.randint(5, 240))
        gid = f"90000000000{n:03d}"
        project = PartnerProject(
            gid=gid, name=f"{started:%d.%m.%Y} - {partner}", partner_name=partner, started_on=started,
            owner_name=betreuer, permalink_url=None, position=n, synced_at=now,
            fields={"Partner von": betreuer, "Aktivität": r.choice(["MVP - prioritized", "MVP - prioritized", "Aktiv"]),
                    "Wohnort des Partners": city, "Bundesland": land, "Regional-Cluster": cluster,
                    "Finanz-Stärke": r.choice(["hoch", "mittel", "niedrig"])},
        )
        db.add(project)
        progress = PROGRESS[n]
        tasks = _new_template_tasks(r, gid, partner, betreuer, city, progress, today) if progress is not None \
            else _old_template_tasks(r, gid, partner, betreuer, city, today)
        db.add_all(tasks)
        db.add_all(_comments(r, tasks, partner, betreuer, now))
    db.flush()


def _comments(r: random.Random, tasks: list[PartnerTask], partner: str, betreuer: str,
              now: datetime) -> list[PartnerComment]:
    """Short threads on open tasks, newest in the last days, partner and partner manager taking turns."""
    open_tasks = [t for t in tasks if not t.completed]
    # properties and "your task" items get talked about most
    hot = [t for t in open_tasks if any(f["name"] in ("Studio Adresse", "Aktion nötig?") for f in t.fields)]
    picked = r.sample(hot, min(len(hot), r.randint(3, 6))) + r.sample(open_tasks, min(len(open_tasks), r.randint(2, 5)))
    out: list[PartnerComment] = []
    seen: set[str] = set()
    for t in picked:
        if t.gid in seen:
            continue
        seen.add(t.gid)
        when = now - timedelta(days=r.randint(0, 30), hours=r.randint(0, 23), minutes=r.randint(0, 59))
        partner_first = r.random() < 0.5
        for i in range(r.randint(1, 4)):
            by_partner = (i % 2 == 0) == partner_first
            out.append(PartnerComment(
                gid=f"{t.gid}c{i}", project_gid=t.project_gid, task_gid=t.gid,
                author_name=partner if by_partner else betreuer,
                text=r.choice(COMMENTS_PARTNER if by_partner else COMMENTS_BETREUER), created_at=when,
            ))
            when += timedelta(hours=r.randint(1, 30))
            if when > now:
                break
    return out


def _property_tasks(r: random.Random, city: str, n: int) -> list[tuple[str, dict]]:
    out = []
    for _ in range(n):
        qm = r.choice([380, 420, 480, 520, 600, 650, 720])
        rent = round(qm * r.uniform(7.5, 12.5) / 10) * 10
        address = f"{r.choice(STREETS)} {r.randint(2, 140)}, {r.randint(10000, 99999)} {city}"
        pot7 = r.randint(18, 90) * 100
        out.append((address, {"qm": qm, "rent": rent, "nk": round(r.uniform(1.5, 4.0), 2),
                              "umbau": round(qm * r.uniform(250, 600), -3), "free": r.choice([0, 0, 1, 2, 3, 3, 6]),
                              "pot7": pot7, "pot10": pot7 + r.randint(10, 60) * 100,
                              "pot15": pot7 + r.randint(70, 200) * 100}))
    return out


def _new_template_tasks(r: random.Random, gid: str, partner: str, betreuer: str, city: str, progress: int,
                        today: date) -> list[PartnerTask]:
    tasks: list[PartnerTask] = []
    current = AREA_ORDER[progress]

    def add(name: str, area: str, status: str | None, aktion: str | None, notes: str | None,
            extra: list[dict] | None = None, attachments: list[dict] | None = None, assignee: str | None = None) -> None:
        idx = AREA_ORDER.index(area)
        # partners in the first phase still have about half of their start tasks open
        done = idx < progress and not (idx == 0 and progress == 1 and r.random() < 0.5)
        fields = [_enum_value("Bereich", area, BEREICH)]
        if status:
            fields.append(_enum_value(f"Status - {area}", status, STATUS[area]))
        if aktion and not done:
            fields.append(_enum_value("Aktion nötig?", aktion if idx <= progress else "Noch nicht begonnen", AKTION))
        due = None
        if not done and (area == current or aktion == "Deine Aufgabe") and r.random() < 0.7:
            due = today + timedelta(days=r.randint(-6, 21))
        tasks.append(PartnerTask(
            project_gid=gid, gid=f"{gid}{len(tasks):04d}", position=len(tasks), name=name, completed=done,
            completed_at=datetime.combine(today - timedelta(days=r.randint(1, 60)), datetime.min.time(), UTC)
            if done else None,
            due_on=due, assignee_name=assignee or (partner if aktion == "Deine Aufgabe" else betreuer),
            section_name="🚀 Dein Start", notes=notes, fields=fields + (extra or []), attachments=attachments or [],
            num_subtasks=r.choice([0, 0, 0, 1, 2, 3]), permalink_url=None,
            modified_at=datetime.combine(today - timedelta(days=r.randint(0, 20)), datetime.min.time(), UTC),
        ))

    for area, name, status, aktion, notes in NEW_TEMPLATE:
        add(name, area, status, aktion, notes)
    # Found properties: address cards with the key numbers, spread over the property pipeline.
    pipeline = [s for s, _ in STATUS["Immobilie"]][1:]
    for n, (address, k) in enumerate(_property_tasks(r, city, r.randint(2, 5))):
        # partners past the property phase have a signed lease (their studio) and an opening date
        signed = progress >= 3 and n == 0
        status = "Mietvertrag unterschrieben" if signed else r.choice(pipeline[: 4 + 2 * progress])
        extra = [_plain("Studio Adresse", address), _plain("QM-Fläche", str(k["qm"]), "number"),
                 _plain("Kaltmiete (mtl.)", str(k["rent"]), "number"),
                 _plain("Preis pro QM (Kaltmiete)", f"{k['rent'] / k['qm']:.2f}", "number"),
                 _plain("Nebenkosten pro QM (mtl.)", f"{k['nk']:.2f}", "number"),
                 _plain("Umbaukosten", str(int(k["umbau"])), "number"),
                 _plain("Mietfreie Monate", str(k["free"]), "number"),
                 _plain("7min-Potential", str(k["pot7"]), "number"),
                 _plain("10min-Potential", str(k["pot10"]), "number"),
                 _plain("15min-Potential", str(k["pot15"]), "number")]
        if signed:
            opening = today + timedelta(days=r.randint(20, 120))
            extra.append(_plain("Tag der Eröffnung", opening.isoformat(), "date"))
        files = [{"name": "Exposé.pdf", "url": None}] + ([{"name": "Grundriss.pdf", "url": None}] if r.random() < 0.5 else [])
        add(address, "Immobilie", status, None, f"Objekt in {city}, {k['qm']} m², Kaltmiete {k['rent']} € / Monat.",
            extra, files, assignee=betreuer)
    return tasks


def _old_template_tasks(r: random.Random, gid: str, partner: str, betreuer: str, city: str,
                        today: date) -> list[PartnerTask]:
    tasks: list[PartnerTask] = []
    for section, name, art, status in OLD_TEMPLATE:
        fields = [_enum_value("Art", art, ART), _enum_value("Status - Aufgabe", status, STATUS_AUFGABE)]
        tasks.append(PartnerTask(
            project_gid=gid, gid=f"{gid}{len(tasks):04d}", position=len(tasks), name=name,
            completed=section == "🚀 DEINE Aufgaben" and r.random() < 0.5, due_on=None,
            assignee_name=partner if art == "Aufgabe - Partner" else betreuer, section_name=section,
            notes=WELCOME if art == "Startaufgabe" else None, fields=fields, attachments=[], num_subtasks=0,
            permalink_url=None, modified_at=datetime.combine(today, datetime.min.time(), UTC),
        ))
    old = [s for s, _ in STATUS_IMMO_OLD]
    for address, k in _property_tasks(r, city, r.randint(3, 5)):
        fields = [_enum_value("Art", "Immobilie", ART),
                  _enum_value("Status - Immobilie", r.choice(old[:7]), STATUS_IMMO_OLD, F["Status - Immobilie (alt)"]),
                  _plain("Studio Adresse", address), _plain("QM-Fläche", str(k["qm"]), "number")]
        tasks.append(PartnerTask(
            project_gid=gid, gid=f"{gid}{len(tasks):04d}", position=len(tasks), name=address, completed=False,
            due_on=today + timedelta(days=r.randint(0, 14)), assignee_name=betreuer, section_name="🏠 Immobilien",
            notes=None, fields=fields, attachments=[{"name": "Exposé.pdf", "url": None}], num_subtasks=0,
            permalink_url=None, modified_at=datetime.combine(today, datetime.min.time(), UTC),
        ))
    return tasks


def main() -> None:
    engine = asana_store.new_engine()
    with Session(engine) as db:
        seed_partner_board(db, datetime.now(UTC).date())
        db.commit()
    asana_store.write(asana_store.SAMPLE.path, engine)
    print(f"Wrote {asana_store.SAMPLE.path} ({asana_store.SAMPLE.path.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
