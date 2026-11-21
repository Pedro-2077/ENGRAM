import { Ico } from "./components";
import { isOffline, useNet } from "./offline";

const UP = "M12 16V5 M7.5 9.5L12 5l4.5 4.5 M5 19h14";
const OFF = "M3 3l18 18 M8.6 8.7A5 5 0 0 0 7 18h10.5 M20.5 16.6A4 4 0 0 0 17.5 11h-.7A6 6 0 0 0 11 6.1";

/** Etiqueta no item mudado sem internet (some quando subir). */
export function UpChip() {
  return <span className="upchip"><Ico d={UP} s={12} />Esperando para subir</span>;
}

/** Linha no editor quando está sem internet: salva neste aparelho e sobe depois. */
export function OfflineEditNote({ what = "o cartão" }: { what?: string }) {
  useNet();
  if (!isOffline()) return null;
  return <p className="offhint"><Ico d={OFF} s={15} /><span>Sem internet: {what} fica salvo neste aparelho e sobe sozinho quando a internet voltar.</span></p>;
}

export const UP_ICON = UP;
