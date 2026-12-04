# Printing goes through the browser and PDFs, with PrintNode as the deferred automatic path

The cafe needs day run sheets, per-order Dockets and per-box name Labels across a mix
of paper sizes, and asked for a direct printer connection. Browsers deliberately
cannot address a printer directly. What they can do is hand a correctly sized
document to any printer the operating system already has — which already covers plain
A4, Avery 21-up label sheets, Dymo-style single-label printers and 80mm thermal
dockets, since all of those install as ordinary system printers.

So: every printable is a PDF laid out to an explicit page size, either printed from
the browser or downloaded. The operator chooses what to print and on what stock, and
that choice is a per-cafe setting rather than a code change.

## Consequences

- No printer integration and no hardware requirement. A cafe uses whatever printer it
  already owns.
- PrintNode is the named path to unattended printing: a small client on a computer at
  the venue, free to 50 jobs a month and about US$9/month for 5,000. It reuses the
  same PDFs, so adopting it later is a small job. At roughly 75 jobs a month this
  cafe would sit on the US$9 tier.
- A cloud-connected printer (Star CloudPRNT, Epson Server Direct Print) is the
  alternative where a venue will not keep a computer switched on, at the cost of
  buying a specific printer.
