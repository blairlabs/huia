import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { ImageThumbnail } from "@/components/image-thumbnail";
import { AutoSaveImage } from "@/components/settings/auto-save-controls";
import { SettingsRow } from "@/components/settings/settings-layout";

async function noop() {}

test("an empty image setting renders Upload without Remove alongside its leading preview", () => {
  const markup = renderToStaticMarkup(
    <SettingsRow
      label="Event image"
      control="compact"
      leading={<ImageThumbnail alt="Event image" aspect="wide" />}
    >
      <AutoSaveImage
        hasImage={false}
        maxBytes={1024}
        onUpload={noop}
        onRemove={noop}
        uploadErrorLabel="Could not upload event image"
        removeErrorLabel="Could not remove event image"
        uploadAriaLabel="Upload event image"
      />
    </SettingsRow>,
  );

  expect(markup).toContain("Event image");
  expect(markup).toContain("Upload");
  expect(markup).toContain('aria-label="Upload event image"');
  expect(markup).not.toContain("Replace");
  expect(markup).not.toContain("Remove");
});

test("a populated image setting renders Replace and Remove", () => {
  const markup = renderToStaticMarkup(
    <SettingsRow
      label="Icon"
      control="compact"
      leading={<ImageThumbnail src="https://example.org/icon.webp" alt="Icon" aspect="square" />}
    >
      <AutoSaveImage
        hasImage
        maxBytes={1024}
        onUpload={noop}
        onRemove={noop}
        uploadErrorLabel="Could not upload icon"
        removeErrorLabel="Could not remove icon"
        uploadAriaLabel="Upload organisation icon"
      />
    </SettingsRow>,
  );

  expect(markup).toContain('src="https://example.org/icon.webp"');
  expect(markup).toContain("Replace");
  expect(markup).toContain("Remove");
});

test("a disabled image setting disables both actions", () => {
  const markup = renderToStaticMarkup(
    <AutoSaveImage
      hasImage
      disabled
      maxBytes={1024}
      onUpload={noop}
      onRemove={noop}
      uploadErrorLabel="Could not upload logo"
      removeErrorLabel="Could not remove logo"
      uploadAriaLabel="Upload organisation logo"
    />,
  );

  expect(markup.match(/disabled=""/gu)).toHaveLength(2);
});
