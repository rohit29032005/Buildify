// Optional public contact details. Never infer these from OAuth credentials or
// a developer's private environment. Invalid values are not rendered as links.
export function siteContact() {
  const name = process.env.SITE_OPERATOR_NAME?.trim();
  const email = process.env.SITE_CONTACT_EMAIL?.trim();
  return {
    name: name && name.length <= 120 && !/[\u0000-\u001f\u007f]/.test(name) ? name : null,
    email: email && email.length <= 254 && /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/.test(email) ? email : null,
  };
}
