import { permanentRedirect } from "next/navigation";

/** Old address, with an accent. Kept because it was given to other companies. */
export default function OldTermsPage() {
  permanentRedirect("/politica-de-servico");
}
