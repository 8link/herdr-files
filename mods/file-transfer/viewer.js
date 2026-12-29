// The window that shows one file. `ft` is the FileTransfer it is part of.

import { div, image } from "gpui-kit";
import { v_flex, h_flex, Editor, TextView } from "gpui-base";
import { sizeText } from "./transfer.js";

export function renderViewer(ft, { t, size, button, hold, progress }) {
  const view = ft.viewing, idle = !ft.busy && !ft.job;
  const about = [view.image && `${view.image.width} × ${view.image.height}`, view.size !== undefined && sizeText(view.size)].filter(Boolean).join("  ·  ");
  const body = () => {
    if (view.editor) return Editor.new(view.editor).size_full().text_color(t.foreground);
    if (view.kind === "markdown") return div().id("ft-view-page").size_full().px(18).py(12).child(
      TextView.markdown("ft-view-markdown", view.text).size_full().text_size(14).selectable(true).scrollable(true).on_link_click((url, cx) => ft.follow(url, cx)));
    if (!view.source) return div().p(14).text_color(t.muted).child(ft.busy ?? (ft.job ? "Loading the image…" : ft.error ?? ""));
    const { width, height } = view.image, picture = image(view.source).id("ft-view-image");
    if (view.actual) return div().id("ft-view-scroll").size_full().overflow_scroll().child(picture.w(width).h(height).flex_none());
    // Shrunk to fit, never enlarged.
    return h_flex().size_full().p(8).items_center().justify_center().child(picture.size_full().max_w(width).max_h(height));
  };
  return v_flex().id("file-view").track_focus(ft.handle).relative().w(size.width).h(size.height).flex_none().p(16).gap(10).bg(t.popover).text_size(13).text_color(t.foreground)
    .on_key_down((e, cx) => {
      if (e.key !== "escape") return;
      cx.stop_propagation();
      ft.leave(cx);
    })
    .child(h_flex().flex_none().items_center().gap(8)
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_size(15).font_semibold().child(view.name))
        .child(div().truncate().text_size(12).text_color(t.muted).child(about || " ")))
      .when(Boolean(view.source), (el) => el.child(button("ft-view-actual", view.actual ? "Fit" : "Actual size", true, false, (cx) => { view.actual = !view.actual; cx.notify(); })))
      .child(button("ft-view-open", "Preview", idle, false, (cx) => ft.preview({ name: view.name }, cx)))
      .when(Boolean(ft.on), (el) => el.child(button("ft-view-download", "Download…", idle, false, (cx) => ft.download(cx, [view.name]))))
      .child(button("ft-close", "Close", true, false, (cx) => ft.leave(cx))))
    .child(hold(div().id("ft-view-body")).flex_1().min_h(0).rounded(9).border_1().border_color(t.border).bg(t.background).overflow_hidden().child(body()))
    .when(Boolean(view.cut), (el) => el.child(div().flex_none().text_color(t.muted).child(`Only the first ${sizeText(view.cut)} is shown.`)))
    .when(Boolean(ft.note), (el) => el.child(div().flex_none().text_color(t.ansi2).child(ft.note)))
    // Without anything to show, it is there instead.
    .when(Boolean(ft.error) && Boolean(view.editor || view.source || view.text !== undefined), (el) => el.child(div().flex_none().text_color(t.ansi1).child(ft.error)))
    .when(Boolean(progress), (el) => el.child(v_flex().flex_none().gap(6)
      .child(h_flex().gap(8).child(div().flex_1().min_w(0).truncate().child(progress.text)).child(div().flex_none().text_color(t.muted).child(progress.detail ?? "")))
      .child(div().w(size.width - 32).h(8).rounded(4).bg(t.hover).child(div().h(8).w(Math.max(8, (size.width - 32) * progress.share)).rounded(4).bg(t.accent)))));
}
