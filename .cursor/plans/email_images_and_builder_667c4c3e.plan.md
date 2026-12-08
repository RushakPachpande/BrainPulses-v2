---
name: Email images and builder
overview: Fix registration-email images so they appear in sent mail and every admin preview, stop participant Edit and Delete from opening the view dialog first, and move form settings plus the thank-you message above the builder while the side panels grow with the page.
todos:
  - id: email-images
    content: Rewrite cid/data image tags for any attribute order and inline images in every admin preview
    status: completed
  - id: row-actions
    content: Stop menu Edit and Delete from also opening the participant view dialog
    status: completed
  - id: builder-layout
    content: Drop side-panel scroll and move Form Settings and Thank You above the builder grid
    status: completed
isProject: false
---

# Email images, participant actions, and builder layout

## 1. Email images

Private images are stored as `<img data-file-id="…">`. Two gaps drop them.

- Sent mail rewrites that tag to `cid:` only when the attributes are exactly `data-file-id` then `alt` and nothing else ([api/src/modules/mail/send.ts](api/src/modules/mail/send.ts) `htmlWithCid` / `htmlWithData`). The editor and sanitizer emit `alt` first, or `src` plus `data-file-id`, so the bytes are attached but the HTML still points at `data-file-id`, which mail clients ignore.
- Admin preview iframes put that HTML straight into `srcDoc` ([admin/src/pages/settings-email-templates.tsx](admin/src/pages/settings-email-templates.tsx), [admin/src/components/registration-email-card.tsx](admin/src/components/registration-email-card.tsx)). A new tab inlines files, but the in-page preview never does. `showStoredEmailImages` only runs on a div, not an iframe.

Change `htmlWithCid` and `htmlWithData` to find any `<img>` that has `data-file-id`, in any attribute order, and set `src` to the cid or data URL while keeping `alt` and safe layout attributes. Keep https image URLs as they are.

Before every admin preview (template dialog, registration email card, form view), run the same file inlining used by `openEmailPreviewTab` in [admin/src/lib/email-preview.ts](admin/src/lib/email-preview.ts), including the iframe path. Image tokens (`{{sponsor_image}}`, contest, quiz, assessment) stay on the existing server fill in [api/src/modules/mail/deliver.ts](api/src/modules/mail/deliver.ts).

Add a mail test for an image whose `alt` comes before `data-file-id`, and one with an extra `src=""`, asserting the outbound HTML uses `cid:` and the file id is still collected.

Restart the API on port 3002 after this change so registration sends pick it up.

## 2. Participant row actions

On the registered-participants table, Edit and Delete open the view dialog first because the actions menu is portaled. It closes on press, and the click lands on the row, which calls `onRowOpen` and forces view mode ([admin/src/pages/contest-form-view.tsx](admin/src/pages/contest-form-view.tsx), [admin/src/components/responsive-records.tsx](admin/src/components/responsive-records.tsx)). Delete’s confirm then sits behind that dialog.

In [admin/src/components/row-actions.tsx](admin/src/components/row-actions.tsx), mark a short window when a menu item is chosen. The row click handler ignores clicks inside that window, and also ignores `[role="menuitem"]`. View still opens from the View action or a click on the row itself. Edit opens edit mode directly. Delete opens the warning, then the password, without the view dialog.

## 3 and 4. Form builder panels

In [admin/src/components/contest-form-builder.tsx](admin/src/components/contest-form-builder.tsx), the Add fields and Settings columns use `xl:sticky xl:max-h-[calc(100dvh-2rem)] xl:overflow-y-auto`, so their bottoms are clipped inside a nested scroller.

- Remove that max-height, inner scroll, and sticky clipping. Let both columns be as tall as their content and stretch with the form column. The page scrolls; the panels do not have their own scroll.
- Move **Form Settings** and **Thank You Message** into a tab list above the three-column grid, full width, wrapping on a phone, with the existing 44px tab height. Their content renders above the grid.
- The right column keeps **Field Settings** only, with no tab strip.

Existing tokens and the current tab component stay. No new palette.