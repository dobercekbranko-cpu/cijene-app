package hr.cijene.app;

import java.nio.file.Files;
import java.nio.file.Paths;

/** See test-web.yml. */
final class PriceNewsTest {
    private static Double n(String s) {
        return s.trim().isEmpty() ? null : Double.valueOf(s.trim());
    }

    public static void main(String[] a) throws Exception {
        int rows = 0;
        for (String l : Files.readAllLines(Paths.get(a[0]))) {
            if (l.trim().isEmpty() || l.startsWith("#")) continue;
            String[] c = l.split("\\|", -1);
            boolean want = c[4].trim().equals("yes");
            if (PriceNews.isNews(n(c[3]), n(c[2]), n(c[1])) != want) throw new AssertionError(l);
            rows++;
        }
        if (rows < 10) throw new AssertionError("only " + rows + " rows");
        System.out.println(rows + " price rules ok");
    }
}
