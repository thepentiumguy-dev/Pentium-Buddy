import {
  Folder, Lock, File, FileVideo, FileAudio, FileImage, FileText, FileArchive, Package, FileCode, Cog,
} from 'lucide-react';
import { categoryOf, CATEGORIES } from '../lib/fileTypes.js';

const BY_CAT = {
  video: FileVideo, audio: FileAudio, image: FileImage, document: FileText, archive: FileArchive,
  app: Package, code: FileCode, system: Cog, other: File,
};

export default function ItemIcon({ item, size = 16 }) {
  if (item.isDir) {
    const Icon = item.denied ? Lock : Folder;
    return <Icon size={size} className="ico ico-folder" fill={item.denied ? 'none' : 'currentColor'} fillOpacity={0.18} />;
  }
  const ext = item.ext ?? (item.name.includes('.') ? item.name.split('.').pop().toLowerCase() : '');
  const cat = categoryOf(ext);
  const Icon = BY_CAT[cat];
  return <Icon size={size} className="ico" style={{ color: CATEGORIES[cat].color }} />;
}
