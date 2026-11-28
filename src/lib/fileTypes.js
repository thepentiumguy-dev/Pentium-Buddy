export const CATEGORIES = {
  video: { label: 'Videos', color: 'var(--c-video)' },
  audio: { label: 'Audio', color: 'var(--c-audio)' },
  image: { label: 'Images', color: 'var(--c-image)' },
  document: { label: 'Documents', color: 'var(--c-doc)' },
  archive: { label: 'Archives', color: 'var(--c-archive)' },
  app: { label: 'Apps & Installers', color: 'var(--c-app)' },
  code: { label: 'Code & Data', color: 'var(--c-code)' },
  system: { label: 'System', color: 'var(--c-system)' },
  other: { label: 'Other', color: 'var(--c-other)' },
};

const MAP = {
  video: 'mp4 mkv avi mov wmv flv webm m4v mpg mpeg 3gp ts m2ts vob ogv rmvb',
  audio: 'mp3 wav flac aac ogg m4a wma opus aiff alac mid midi amr',
  image: 'jpg jpeg png gif bmp webp tif tiff svg ico heic heif raw cr2 nef arw dng psd ai xcf avif',
  document: 'pdf doc docx xls xlsx ppt pptx txt rtf odt ods odp csv md epub mobi pages key numbers one xps',
  archive: 'zip rar 7z tar gz bz2 xz tgz iso img cab zst lz lzma wim esd vhd vhdx vmdk',
  app: 'exe msi msix appx apk xapk aab dmg pkg deb rpm appimage jar bat cmd ps1 lnk',
  code: 'js jsx ts tsx mjs cjs json xml yml yaml html htm css scss less py pyc java class c cpp h hpp cs go rs rb php swift kt sql db sqlite mdb ldb log ini cfg conf toml map wasm ipynb sh lua dart vue pak asar node',
  system: 'exo dll sys mui cat dat bin etl evtx tmp cache bak old manifest inf drv ocx cpl efi msp mum pf regtrans-ms blf log1 log2 nls ttf otf fon woff woff2 chm cur ani',
};

const LOOKUP = {};
for (const [cat, list] of Object.entries(MAP)) for (const e of list.split(' ')) LOOKUP[e] = cat;

export const categoryOf = (ext) => LOOKUP[ext] || 'other';

export function groupByCategory(types) {
  const groups = {};
  for (const t of types) {
    const c = categoryOf(t.ext);
    const g = groups[c] || (groups[c] = { key: c, ...CATEGORIES[c], count: 0, size: 0, exts: 0 });
    g.count += t.count;
    g.size += t.size;
    g.exts++;
  }
  return Object.values(groups).sort((a, b) => b.size - a.size);
}
