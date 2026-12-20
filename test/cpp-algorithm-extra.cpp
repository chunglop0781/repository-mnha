
#include <bits/stdc++.h>
using namespace std;
int main(){
 vector<int> a={1,2,2,4};
 cout<<is_sorted(a.begin(),a.end())<<"\n";
 cout<<(adjacent_find(a.begin(),a.end())-a.begin())<<"\n";
 cout<<(find_if_not(a.begin(),a.end(),[](int x){return x<2;})-a.begin())<<"\n";
 a[2]=0;
 cout<<is_sorted(a.begin(),a.end())<<" "<<(is_sorted_until(a.begin(),a.end())-a.begin())<<"\n";
 auto e=remove(a.begin(),a.end(),2);
 cout<<(e-a.begin())<<"\n";
}
