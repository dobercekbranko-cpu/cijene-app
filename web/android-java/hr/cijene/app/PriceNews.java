package hr.cijene.app;

/** When a price is worth a notification. The same rule as src/lib/priceNews.ts; both are checked with priceNews.cases.txt. */
final class PriceNews {
    private static final double CENT = 0.005;

    private PriceNews() {}

    /** Cheaper than last time; with a wished price only when the price comes down to it. */
    static boolean isNews(Double now, Double seen, Double target) {
        if (now == null || seen == null) return false;
        if (target != null) return now <= target + CENT && seen > target + CENT;
        return now < seen - CENT;
    }
}
