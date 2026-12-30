// Tries to reach a server that does not exist, so that scripts/ci/e2e-ios.sh knows that the
// simulator's log shows connections.
#import <Foundation/Foundation.h>

int main(void) {
  dispatch_semaphore_t done = dispatch_semaphore_create(0);
  NSURL *nowhere = [NSURL URLWithString:@"https://127.0.0.1:9"];
  [[NSURLSession.sharedSession dataTaskWithURL:nowhere
                             completionHandler:^(NSData *data, NSURLResponse *answer, NSError *error) {
                               dispatch_semaphore_signal(done);
                             }] resume];
  return (int)dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, 20 * NSEC_PER_SEC));
}
