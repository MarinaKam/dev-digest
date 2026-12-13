//// good: real import
import { isReviewStale } from './stale-review';
const onStale = vi.fn();

//// bad: module mock
vi.mock('./stale-review', () => ({ isReviewStale: () => true }));

//// bad: spy on the function
vi.spyOn(staleReview, 'isReviewStale').mockReturnValue(true);

//// bad: replaced by a fake
const isReviewStale = vi.fn(() => true);
