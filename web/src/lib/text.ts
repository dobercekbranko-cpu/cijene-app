/** Lower-case and drop Croatian diacritics, so "cokolada" finds "čokolada". Đ becomes "dj". */
export function fold(s: string): string {
  return s
    .toLowerCase()
    .replace(/đ/g, 'dj')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
}
