// Runs inside the iPhone simulator and shows Face ID a matching face every second.
#include <notify.h>
#include <stdio.h>
#include <time.h>
#include <unistd.h>

int main(void) {
  setbuf(stdout, NULL);
  printf("Showing faces\n");
  time_t last = time(NULL);
  for (;;) {
    uint32_t status = notify_post("com.apple.BiometricKit_Sim.pearl.match");
    if (status != NOTIFY_STATUS_OK) printf("Error %u\n", status);
    sleep(1);
    time_t now = time(NULL);
    if (now - last > 5) printf("%.8s No face for %ld s\n", ctime(&now) + 11, (long)(now - last));
    last = now;
  }
}
