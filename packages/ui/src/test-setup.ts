// jsdom has no top layer. These stubs let ui-sdk popups render in a test;
// check their real behavior in a browser.
const openPopovers = new WeakSet<Element>();
HTMLElement.prototype.showPopover = function () {
  openPopovers.add(this);
};
HTMLElement.prototype.hidePopover = function () {
  openPopovers.delete(this);
};
const matches = Element.prototype.matches;
Element.prototype.matches = function (this: Element, selector: string) {
  return selector === ":popover-open"
    ? openPopovers.has(this)
    : matches.call(this, selector);
} as typeof matches;
Element.prototype.getAnimations = () => [];
Element.prototype.checkVisibility = () => true;
document.head.append(
  Object.assign(document.createElement("style"), {
    textContent: "[popover] { display: block !important }",
  }),
);
